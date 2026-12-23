-- What happens when a self-serve studio's free trial ends without a plan (owner, 23 Dec 2026,
-- "Ask admins for a plan"):
--   * Admin pages show only "Choose a plan" and "Download your data" (the app does this).
--     Nothing is deleted.
--   * Client pages keep taking bookings until tenants.bookings_close_at (14 days after the
--     trial ends), then take no new bookings: no new engagements or shop orders. Payments are
--     not touched, so links to pay money already owed always keep working.
--   * Paying for a plan (a saved card) opens everything again and makes the studio active on
--     the full plan.
--
-- Studios OpalSwift set up itself (all three live studios) have no bookings_close_at, so none
-- of this can ever apply to them.

-- True unless the studio's trial ended, its booking grace ran out, and it has no plan.
CREATE OR REPLACE FUNCTION public.studio_taking_new_bookings(p_tenant_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT NOT EXISTS (
    SELECT 1 FROM tenants t
    WHERE t.id = p_tenant_id
      AND t.bookings_close_at IS NOT NULL
      AND t.bookings_close_at <= now()
      AND NOT EXISTS (
        SELECT 1 FROM studio_subscriptions s
        WHERE s.tenant_id = t.id AND s.card_token_enc IS NOT NULL
      )
  );
$$;
COMMENT ON FUNCTION public.studio_taking_new_bookings(UUID) IS
  'False once a self-serve studio''s trial and booking grace have passed with no OpalSwift plan.';
REVOKE ALL ON FUNCTION public.studio_taking_new_bookings(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.studio_taking_new_bookings(UUID) TO anon, authenticated, service_role;

-- Every way in to a new booking (class sign-up, appointment, project, shop order) inserts one
-- of these rows, so the check sits on the insert itself.
CREATE OR REPLACE FUNCTION public.refuse_booking_when_studio_closed()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NOT studio_taking_new_bookings(NEW.tenant_id) THEN
    RAISE EXCEPTION 'studio_not_taking_bookings' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS engagements_studio_taking_bookings ON public.engagements;
CREATE TRIGGER engagements_studio_taking_bookings
  BEFORE INSERT ON public.engagements
  FOR EACH ROW EXECUTE FUNCTION public.refuse_booking_when_studio_closed();

DROP TRIGGER IF EXISTS shop_orders_studio_taking_bookings ON public.shop_orders;
CREATE TRIGGER shop_orders_studio_taking_bookings
  BEFORE INSERT ON public.shop_orders
  FOR EACH ROW EXECUTE FUNCTION public.refuse_booking_when_studio_closed();

-- Paying for a plan (the card is saved with the first payment) makes the studio active on the
-- full plan: there is one plan, with everything included.
CREATE OR REPLACE FUNCTION public.activate_studio_on_plan()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.card_token_enc IS NOT NULL THEN
    UPDATE tenants
       SET sub_status = 'active', plan = 'professional'
     WHERE id = NEW.tenant_id
       AND (sub_status IS DISTINCT FROM 'active' OR plan IS DISTINCT FROM 'professional');
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.activate_studio_on_plan() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS studio_subscriptions_activate ON public.studio_subscriptions;
CREATE TRIGGER studio_subscriptions_activate
  AFTER INSERT OR UPDATE OF card_token_enc ON public.studio_subscriptions
  FOR EACH ROW EXECUTE FUNCTION public.activate_studio_on_plan();

-- A trial that ended without a plan keeps the full feature set: there is one plan, and what
-- the studio can do after its trial is set by the admin pages and bookings_close_at above,
-- not by dropping features. Otherwise as in 20261222084000_health_fund_apps.
CREATE OR REPLACE FUNCTION private.tenant_default_features(p_tenant_id UUID)
RETURNS TEXT[]
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_plan           tenant_plan;
  v_skin           TEXT;
  v_status         TEXT;
  v_trial_ends_at  TIMESTAMPTZ;
  v_effective_plan tenant_plan;
  v_flow           TEXT;
  v_classes        BOOLEAN;
  v_families       BOOLEAN;
  v_booking        BOOLEAN;
  v_sports         BOOLEAN;
BEGIN
  SELECT t.plan, t.skin, t.sub_status, t.trial_ends_at,
         t.payment_flow, t.teaches_classes, t.family_accounts, t.client_booking, t.sports_fitness
    INTO v_plan, v_skin, v_status, v_trial_ends_at,
         v_flow, v_classes, v_families, v_booking, v_sports
  FROM tenants t
  WHERE t.id = p_tenant_id;

  IF NOT FOUND THEN
    RETURN ARRAY[]::TEXT[];
  END IF;

  -- Trialing (free beta with no end date, or a self-serve trial, running or ended) gets the
  -- professional set (owner, 23 Dec 2026: one plan, everything included).
  IF v_status = 'trialing' THEN
    v_effective_plan := 'professional';
  ELSE
    v_effective_plan := v_plan;
  END IF;

  RETURN ARRAY(
    SELECT fd.key
    FROM   feature_definitions fd
    WHERE  fd.deprecated_at IS NULL
      AND (v_effective_plan = 'professional'
           OR (v_effective_plan = 'essential' AND fd.tier_minimum = 'essential'))
      AND (fd.skin_restriction IS NULL OR fd.skin_restriction = v_skin)
      AND (fd.profile_gate IS NULL
           OR (fd.profile_gate = 'recurring'       AND v_flow IN ('recurring', 'both'))
           OR (fd.profile_gate = 'project'         AND v_flow IN ('project', 'both'))
           OR (fd.profile_gate = 'teaches_classes' AND v_classes)
           OR (fd.profile_gate = 'family_accounts' AND v_families)
           OR (fd.profile_gate = 'client_booking'  AND v_booking)
           OR (fd.profile_gate = 'sports_fitness'  AND v_sports))
    ORDER BY fd.key
  );
END;
$$;
REVOKE EXECUTE ON FUNCTION private.tenant_default_features(UUID) FROM PUBLIC, anon, authenticated;
