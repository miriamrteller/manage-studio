-- =============================================================================
-- "Free until" for one studio (owner, 29 Dec 2026): the platform owner gives a studio (a friend
-- trying OpalSwift) a later end to its free trial, in Platform -> Features.
--
-- * platform_set_free_until(studio, day): free to the end of that day, Israel time. It moves the
--   trial end itself, so everything that follows it (the banner, the emails, when bookings pause,
--   the first payment, how long a founder's price is held) follows the new day.
-- * tenants.signup_trial_ends_at: the end the studio signed up with, kept the first time the day is
--   moved. The price a studio was promised at sign-up goes by it (joiningPriceDay in
--   packages/shared/src/platformPlan.ts), so free time never costs a studio its price.
-- No data is changed. To undo: drop the trigger and the two functions, and put my_studio_subscription
-- back as in 20261227003000_joining_price; the new column can stay, unused.
-- =============================================================================
SET lock_timeout = '10s';

ALTER TABLE tenants ADD COLUMN IF NOT EXISTS signup_trial_ends_at TIMESTAMPTZ;
COMMENT ON COLUMN tenants.signup_trial_ends_at IS
  'The trial end the studio signed up with; set only once the platform owner moved trial_ends_at (platform_set_free_until). Its joining price goes by this day.';

CREATE OR REPLACE FUNCTION platform_set_free_until(p_tenant_id UUID, p_day DATE)
RETURNS TIMESTAMPTZ
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_today DATE := (now() AT TIME ZONE 'Asia/Jerusalem')::date;
  v_old   TIMESTAMPTZ;
  v_close TIMESTAMPTZ;
  v_new   TIMESTAMPTZ;
BEGIN
  IF NOT COALESCE(is_super_admin(), false) THEN
    RAISE EXCEPTION 'Not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT trial_ends_at, bookings_close_at INTO v_old, v_close FROM tenants WHERE id = p_tenant_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Studio not found';
  END IF;
  -- A studio OpalSwift set up has no end: a day here would only start one.
  IF v_old IS NULL THEN
    RAISE EXCEPTION 'free_until_no_trial' USING ERRCODE = 'check_violation';
  END IF;
  IF EXISTS (SELECT 1 FROM studio_subscriptions WHERE tenant_id = p_tenant_id AND card_token_enc IS NOT NULL) THEN
    RAISE EXCEPTION 'free_until_on_plan' USING ERRCODE = 'check_violation';
  END IF;
  IF p_day IS NULL OR p_day <= v_today OR p_day > v_today + 366 THEN
    RAISE EXCEPTION 'free_until_bad_day' USING ERRCODE = 'check_violation';
  END IF;

  -- The last second of that day in Israel: the studio reads that day as its last free one.
  v_new := ((p_day + 1)::timestamp AT TIME ZONE 'Asia/Jerusalem') - interval '1 second';
  UPDATE tenants SET
    signup_trial_ends_at = COALESCE(signup_trial_ends_at, v_old),
    trial_ends_at        = v_new,
    -- New bookings pause as long after the end as before.
    bookings_close_at    = v_new + (v_close - v_old),
    -- The emails about the end go again, for the new day.
    trial_emails_sent    = '{}',
    updated_at           = now()
  WHERE id = p_tenant_id;

  -- A founder's price is held as long as its trial and the days after it (claim_private_offer_for),
  -- so free time never costs a founder its price. Never shorter, and a place that ran out stays free.
  UPDATE platform_private_claims
     SET held_until = greatest(held_until, coalesce(v_new + (v_close - v_old), v_new))
   WHERE tenant_id = p_tenant_id AND held_until > now();

  INSERT INTO audit_log (tenant_id, actor_id, action, entity_type, entity_id, before_state, after_state)
  VALUES (p_tenant_id, auth.uid(), 'UPDATE', 'free_until', p_tenant_id,
          jsonb_build_object('trial_ends_at', v_old), jsonb_build_object('trial_ends_at', v_new));
  RETURN v_new;
END;
$$;
REVOKE ALL ON FUNCTION platform_set_free_until(UUID, DATE) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION platform_set_free_until(UUID, DATE) TO authenticated;

-- As in 20261227003000_joining_price, plus signup_trial_ends_at.
DROP FUNCTION my_studio_subscription();
CREATE OR REPLACE FUNCTION my_studio_subscription()
RETURNS TABLE (
  sub_status           TEXT,
  trial_ends_at        TIMESTAMPTZ,
  founder              BOOLEAN,
  free_until           DATE,
  card_last4           TEXT,
  card_expiry          TEXT,
  card_saved_at        TIMESTAMPTZ,
  next_charge_on       DATE,
  failed_attempts      INT,
  last_payment_status  TEXT,
  last_payment_at      TIMESTAMPTZ,
  last_payment_agorot  INT,
  billing_interval     TEXT,
  setup_included       BOOLEAN,
  cancel_at_period_end BOOLEAN,
  paid_through         DATE,
  monthly_amount_agorot INT,
  has_subscription     BOOLEAN,
  pending_interval     TEXT,
  help_parts           TEXT[],
  help_paid_agorot     INT,
  joining_price_until  DATE,
  had_plan_before      BOOLEAN,
  signup_trial_ends_at TIMESTAMPTZ
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tenant UUID := get_my_tenant_id();
BEGIN
  IF v_tenant IS NULL OR NOT EXISTS (
    SELECT 1 FROM user_profiles
    WHERE id = auth.uid() AND tenant_id = v_tenant AND 'tenant_admin' = ANY(role)
  ) THEN
    RAISE EXCEPTION 'tenant_admin role required' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN QUERY
  SELECT t.sub_status, t.trial_ends_at, coalesce(s.founder, false), s.free_until,
         s.card_last4, s.card_expiry, s.card_saved_at, s.next_charge_on, coalesce(s.failed_attempts, 0),
         p.status, p.updated_at, p.amount_agorot,
         s.billing_interval, coalesce(s.setup_included, false), coalesce(s.cancel_at_period_end, false),
         s.paid_through, s.monthly_amount_agorot, (s.tenant_id IS NOT NULL), s.pending_interval,
         coalesce(s.help_parts, '{}'::TEXT[]), studio_help_paid_agorot(t.id),
         s.joining_price_until,
         EXISTS (SELECT 1 FROM platform_payments q WHERE q.tenant_id = t.id AND q.status = 'succeeded' AND q.live_price),
         t.signup_trial_ends_at
  FROM tenants t
  LEFT JOIN studio_subscriptions s ON s.tenant_id = t.id
  LEFT JOIN LATERAL (
    SELECT pp.status, pp.updated_at, pp.amount_agorot FROM platform_payments pp
    WHERE pp.tenant_id = t.id ORDER BY pp.created_at DESC, pp.period_month DESC, pp.attempt DESC LIMIT 1
  ) p ON true
  WHERE t.id = v_tenant;
END;
$$;
REVOKE ALL ON FUNCTION my_studio_subscription() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION my_studio_subscription() TO authenticated;

-- Every signed-in page reads the studio's own row, so a new column needs this grant (the security
-- test checks it).
GRANT SELECT (signup_trial_ends_at) ON TABLE public.tenants TO authenticated;

-- A studio's admin may change their own studio's row (name, colours, payments), and until now that
-- row's free-trial dates too, by calling the database directly. Those are OpalSwift's: they change
-- only through OpalSwift's own functions and server. Found while adding "Free until".
CREATE OR REPLACE FUNCTION guard_tenant_opalswift_columns()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  -- A function of ours runs as its owner, and the server as service_role: only a direct change from
  -- the app's own connection is checked.
  IF current_user NOT IN ('authenticated', 'anon') OR COALESCE(is_super_admin(), false) THEN
    RETURN NEW;
  END IF;
  IF NEW.trial_ends_at IS DISTINCT FROM OLD.trial_ends_at
     OR NEW.signup_trial_ends_at IS DISTINCT FROM OLD.signup_trial_ends_at
     OR NEW.bookings_close_at IS DISTINCT FROM OLD.bookings_close_at
     OR NEW.trial_emails_sent IS DISTINCT FROM OLD.trial_emails_sent THEN
    RAISE EXCEPTION 'opalswift_only' USING ERRCODE = 'insufficient_privilege',
      DETAIL = 'The free trial dates are set by OpalSwift.';
  END IF;
  RETURN NEW;
END;
$$;
COMMENT ON FUNCTION guard_tenant_opalswift_columns() IS
  'Refuses a studio admin changing its own free-trial dates directly; OpalSwift''s functions and server still do.';
DROP TRIGGER IF EXISTS tenants_guard_opalswift_columns ON tenants;
CREATE TRIGGER tenants_guard_opalswift_columns
  BEFORE UPDATE OF trial_ends_at, signup_trial_ends_at, bookings_close_at, trial_emails_sent ON tenants
  FOR EACH ROW EXECUTE FUNCTION guard_tenant_opalswift_columns();
