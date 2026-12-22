-- =============================================================================
-- Health fund apps for sports and fitness studios (owner, 21-22 Dec 2026).
--
-- Members of the Israeli health funds book a studio's classes in their fund's
-- app (Maccabi upapp, Meuhedet WOW, Leumit FIT+, Clalit active+) and pay there.
-- OpalSwift has NO connection to those apps: the studio notes each booking on
-- the class register so the headcount is right, and sees what the app owes it.
--
--   * tenants.sports_fitness: the "Sports or fitness" answer in Settings >
--     Your business (false by default). Only such a studio sees the feature.
--     Changes only through set_business_profile() (audited), like the others.
--   * tenant_health_fund_settings: the studio's own switch (OFF by default; no
--     row = off), the apps it is on, and what each app pays it per visit
--     (optional; nothing is published, so nothing is prefilled).
--   * health_fund_visits: one row per health fund booking on a class date.
--     Paid once the studio marks the app's payment as received.
--
-- ADDITIVE MIGRATION: new column, tables and functions; set_business_profile()
-- gains one parameter, so the old signature is dropped.
-- DEPENDENCIES: 20261103213000 (set_business_profile, guard),
--               register helpers (private.can_take_register, class_session_starts_at)
-- =============================================================================

ALTER TABLE tenants ADD COLUMN IF NOT EXISTS sports_fitness BOOLEAN NOT NULL DEFAULT false;
COMMENT ON COLUMN tenants.sports_fitness IS
  'The studio teaches sports or fitness classes (Settings > Your business). Shows the Health fund apps settings. Change it with set_business_profile().';
GRANT SELECT (sports_fitness) ON TABLE public.tenants TO authenticated;

-- ── Guard: the setting changes only through the setter ──────────────────────
CREATE OR REPLACE FUNCTION guard_tenant_business_profile()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF current_user IN ('authenticated', 'anon')
     AND (NEW.payment_flow       IS DISTINCT FROM OLD.payment_flow
       OR NEW.teaches_classes    IS DISTINCT FROM OLD.teaches_classes
       OR NEW.family_accounts    IS DISTINCT FROM OLD.family_accounts
       OR NEW.client_booking     IS DISTINCT FROM OLD.client_booking
       OR NEW.health_declaration IS DISTINCT FROM OLD.health_declaration
       OR NEW.sports_fitness     IS DISTINCT FROM OLD.sports_fitness) THEN
    RAISE EXCEPTION 'business_profile_use_setter'
      USING ERRCODE = 'insufficient_privilege',
            HINT = 'Change the business profile with set_business_profile().';
  END IF;
  RETURN NEW;
END;
$$;

-- ── set_business_profile: one more setting ─────────────────────────────────
DROP FUNCTION IF EXISTS set_business_profile(UUID, TEXT, BOOLEAN, BOOLEAN, BOOLEAN, BOOLEAN);
CREATE FUNCTION set_business_profile(
  p_tenant_id          UUID,
  p_payment_flow       TEXT    DEFAULT NULL,
  p_teaches_classes    BOOLEAN DEFAULT NULL,
  p_family_accounts    BOOLEAN DEFAULT NULL,
  p_client_booking     BOOLEAN DEFAULT NULL,
  p_health_declaration BOOLEAN DEFAULT NULL,
  p_sports_fitness     BOOLEAN DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_before JSONB;
  v_after  JSONB;
BEGIN
  -- is_super_admin() is NULL for anonymous callers.
  IF NOT COALESCE(is_super_admin(), false) AND (
       auth.uid() IS NULL
       OR p_tenant_id IS DISTINCT FROM get_my_tenant_id()
       OR NOT EXISTS (SELECT 1 FROM user_profiles WHERE id = auth.uid() AND 'tenant_admin' = ANY(role))
     ) THEN
    RAISE EXCEPTION 'Not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF p_payment_flow IS NOT NULL AND p_payment_flow NOT IN ('recurring', 'project', 'both') THEN
    RAISE EXCEPTION 'payment_flow must be recurring, project or both';
  END IF;

  SELECT jsonb_build_object('payment_flow', payment_flow, 'teaches_classes', teaches_classes,
                            'family_accounts', family_accounts, 'client_booking', client_booking,
                            'health_declaration', health_declaration, 'sports_fitness', sports_fitness)
    INTO v_before FROM tenants WHERE id = p_tenant_id FOR UPDATE;
  IF v_before IS NULL THEN
    RAISE EXCEPTION 'Studio not found';
  END IF;

  UPDATE tenants SET
    payment_flow       = COALESCE(p_payment_flow, payment_flow),
    teaches_classes    = COALESCE(p_teaches_classes, teaches_classes),
    family_accounts    = COALESCE(p_family_accounts, family_accounts),
    client_booking     = COALESCE(p_client_booking, client_booking),
    health_declaration = COALESCE(p_health_declaration, health_declaration),
    sports_fitness     = COALESCE(p_sports_fitness, sports_fitness),
    updated_at         = now()
  WHERE id = p_tenant_id
  RETURNING jsonb_build_object('payment_flow', payment_flow, 'teaches_classes', teaches_classes,
                               'family_accounts', family_accounts, 'client_booking', client_booking,
                               'health_declaration', health_declaration, 'sports_fitness', sports_fitness)
    INTO v_after;

  IF v_after IS DISTINCT FROM v_before THEN
    INSERT INTO audit_log (tenant_id, actor_id, action, entity_type, entity_id, before_state, after_state)
    VALUES (p_tenant_id, auth.uid(), 'UPDATE', 'business_profile', p_tenant_id, v_before, v_after);
  END IF;

  RETURN v_after;
END;
$$;

REVOKE ALL ON FUNCTION set_business_profile(UUID, TEXT, BOOLEAN, BOOLEAN, BOOLEAN, BOOLEAN, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION set_business_profile(UUID, TEXT, BOOLEAN, BOOLEAN, BOOLEAN, BOOLEAN, BOOLEAN) TO authenticated, service_role;

-- ── The studio's own switch ─────────────────────────────────────────────────
-- App ids match HEALTH_FUND_APPS in packages/shared/src/healthFundApps.ts.
CREATE TABLE tenant_health_fund_settings (
  tenant_id   UUID        PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
  enabled     BOOLEAN     NOT NULL DEFAULT false,
  apps        TEXT[]      NOT NULL DEFAULT '{}'
              CHECK (apps <@ ARRAY['upapp', 'wow', 'fit_plus', 'active_plus']::text[]),
  -- What each app pays the studio per visit, in minor units: {"upapp": 2500}. Optional.
  rates_minor JSONB       NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(rates_minor) = 'object'),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
COMMENT ON TABLE tenant_health_fund_settings IS
  'Health fund apps: the studio admin''s own switch (off by default; no row = off), the apps the studio is on, and the optional per-visit rate each pays.';

CREATE TRIGGER trigger_tenant_health_fund_settings_updated_at
  BEFORE UPDATE ON tenant_health_fund_settings
  FOR EACH ROW EXECUTE FUNCTION update_job_details_updated_at();

ALTER TABLE tenant_health_fund_settings ENABLE ROW LEVEL SECURITY;
CREATE POLICY thfs_super_admin ON tenant_health_fund_settings FOR ALL USING (is_super_admin());
CREATE POLICY thfs_tenant_read ON tenant_health_fund_settings FOR SELECT USING (tenant_id = get_my_tenant_id());
CREATE POLICY thfs_admin_insert ON tenant_health_fund_settings FOR INSERT
  WITH CHECK (tenant_id = get_my_tenant_id() AND (SELECT is_my_studio_admin()));
CREATE POLICY thfs_admin_update ON tenant_health_fund_settings FOR UPDATE
  USING (tenant_id = get_my_tenant_id() AND (SELECT is_my_studio_admin()))
  WITH CHECK (tenant_id = get_my_tenant_id());
GRANT SELECT, INSERT, UPDATE ON TABLE tenant_health_fund_settings TO authenticated;
GRANT ALL ON TABLE tenant_health_fund_settings TO service_role;

-- ── Health fund bookings on the register ────────────────────────────────────
CREATE TABLE health_fund_visits (
  id           UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id    UUID        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  offering_id  UUID        NOT NULL REFERENCES offerings(id) ON DELETE CASCADE,
  session_date DATE        NOT NULL,
  app          TEXT        NOT NULL CHECK (app IN ('upapp', 'wow', 'fit_plus', 'active_plus')),
  visitor_name TEXT        NOT NULL CHECK (char_length(btrim(visitor_name)) BETWEEN 1 AND 120),
  created_by   UUID,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- Set when the studio marks the app's payment for this visit as received.
  paid_at      TIMESTAMPTZ
);
COMMENT ON TABLE health_fund_visits IS
  'A member who booked a class through a health fund app, noted on the register by the studio. paid_at: the app''s payment was received.';
CREATE INDEX health_fund_visits_register_idx ON health_fund_visits (offering_id, session_date);
CREATE INDEX health_fund_visits_unpaid_idx ON health_fund_visits (tenant_id, app) WHERE paid_at IS NULL;

-- Admins read them directly ("Owed to you"); the register uses the functions below.
ALTER TABLE health_fund_visits ENABLE ROW LEVEL SECURITY;
CREATE POLICY hfv_super_admin ON health_fund_visits FOR ALL USING (is_super_admin());
CREATE POLICY hfv_admin_read ON health_fund_visits FOR SELECT
  USING (tenant_id = get_my_tenant_id() AND (SELECT is_my_studio_admin()));
GRANT SELECT ON TABLE health_fund_visits TO authenticated;
GRANT ALL ON TABLE health_fund_visits TO service_role;

-- The register's health fund bookings for one class date (admin or the class's teacher).
CREATE OR REPLACE FUNCTION get_health_fund_visits(p_offering_id UUID, p_session_date DATE)
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT private.can_take_register(p_offering_id) THEN
    RAISE EXCEPTION 'health_fund: access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN COALESCE((
    SELECT jsonb_agg(jsonb_build_object('id', v.id, 'app', v.app, 'visitor_name', v.visitor_name,
                                        'paid', v.paid_at IS NOT NULL)
             ORDER BY v.created_at)
      FROM health_fund_visits v
     WHERE v.offering_id = p_offering_id AND v.session_date = p_session_date), '[]'::jsonb);
END;
$$;
REVOKE EXECUTE ON FUNCTION get_health_fund_visits(UUID, DATE) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION get_health_fund_visits(UUID, DATE) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION add_health_fund_visit(p_offering_id UUID, p_session_date DATE, p_app TEXT, p_visitor_name TEXT)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_tenant UUID;
  v_id     UUID;
BEGIN
  IF NOT private.can_take_register(p_offering_id) THEN
    RAISE EXCEPTION 'health_fund: access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT tenant_id INTO v_tenant FROM offerings WHERE id = p_offering_id;
  IF NOT COALESCE((SELECT enabled FROM tenant_health_fund_settings WHERE tenant_id = v_tenant), false) THEN
    RAISE EXCEPTION 'health_fund: switched off';
  END IF;
  IF private.class_session_starts_at(p_offering_id, p_session_date) IS NULL THEN
    RAISE EXCEPTION 'health_fund: the class does not run that day';
  END IF;

  INSERT INTO health_fund_visits (tenant_id, offering_id, session_date, app, visitor_name, created_by)
  VALUES (v_tenant, p_offering_id, p_session_date, p_app, btrim(p_visitor_name), auth.uid())
  RETURNING id INTO v_id;

  INSERT INTO audit_log (tenant_id, actor_id, action, entity_type, entity_id, after_state)
  VALUES (v_tenant, auth.uid(), 'INSERT', 'health_fund_visit', v_id,
          jsonb_build_object('offering_id', p_offering_id, 'session_date', p_session_date, 'app', p_app));
  RETURN v_id;
END;
$$;
REVOKE EXECUTE ON FUNCTION add_health_fund_visit(UUID, DATE, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION add_health_fund_visit(UUID, DATE, TEXT, TEXT) TO authenticated, service_role;

-- Take back a booking added by mistake (not once its payment was marked received).
CREATE OR REPLACE FUNCTION remove_health_fund_visit(p_visit_id UUID)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v health_fund_visits;
BEGIN
  SELECT * INTO v FROM health_fund_visits WHERE id = p_visit_id FOR UPDATE;
  IF NOT FOUND OR NOT private.can_take_register(v.offering_id) THEN
    RAISE EXCEPTION 'health_fund: access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF v.paid_at IS NOT NULL THEN
    RAISE EXCEPTION 'health_fund: already paid';
  END IF;
  DELETE FROM health_fund_visits WHERE id = p_visit_id;
  INSERT INTO audit_log (tenant_id, actor_id, action, entity_type, entity_id, before_state)
  VALUES (v.tenant_id, auth.uid(), 'DELETE', 'health_fund_visit', v.id,
          jsonb_build_object('offering_id', v.offering_id, 'session_date', v.session_date, 'app', v.app));
END;
$$;
REVOKE EXECUTE ON FUNCTION remove_health_fund_visit(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION remove_health_fund_visit(UUID) TO authenticated, service_role;

-- "Mark as paid" on Owed to you: every unpaid visit of that app (studio admin only).
CREATE OR REPLACE FUNCTION mark_health_fund_paid(p_app TEXT)
RETURNS INT LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_tenant UUID := get_my_tenant_id();
  v_count  INT;
BEGIN
  IF v_tenant IS NULL OR NOT is_my_studio_admin() THEN
    RAISE EXCEPTION 'health_fund: access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  UPDATE health_fund_visits SET paid_at = now()
   WHERE tenant_id = v_tenant AND app = p_app AND paid_at IS NULL;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  IF v_count > 0 THEN
    INSERT INTO audit_log (tenant_id, actor_id, action, entity_type, entity_id, after_state)
    VALUES (v_tenant, auth.uid(), 'UPDATE', 'health_fund_paid', v_tenant,
            jsonb_build_object('app', p_app, 'visits', v_count));
  END IF;
  RETURN v_count;
END;
$$;
REVOKE EXECUTE ON FUNCTION mark_health_fund_paid(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION mark_health_fund_paid(TEXT) TO authenticated, service_role;

-- ── The feature: only for studios that answered "Sports or fitness" ─────────
-- profile_gate 'sports_fitness' puts it in the studio's feature set (menu, page).
-- The studio still switches it on itself (tenant_health_fund_settings, off by default).
ALTER TABLE feature_definitions DROP CONSTRAINT IF EXISTS feature_definitions_profile_gate_check;
ALTER TABLE feature_definitions ADD CONSTRAINT feature_definitions_profile_gate_check
  CHECK (profile_gate IN ('recurring', 'project', 'teaches_classes', 'family_accounts', 'client_booking', 'sports_fitness', 'opt_in'));

INSERT INTO feature_definitions (key, description, tier_minimum, skin_restriction, profile_gate) VALUES
  ('offerings:health_fund.apps', 'Health fund apps: note bookings from the health funds'' fitness apps on the register', 'essential', NULL, 'sports_fitness')
ON CONFLICT (key) DO NOTHING;
UPDATE feature_definitions SET profile_gate = 'sports_fitness' WHERE key = 'offerings:health_fund.apps';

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

  -- Free beta: trialing with no end date gets the professional set (deliberate,
  -- see 20261102093252_self_serve_studio_signup). Trial terms are an owner decision.
  IF v_status = 'trialing' AND (v_trial_ends_at IS NULL OR v_trial_ends_at > now()) THEN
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
