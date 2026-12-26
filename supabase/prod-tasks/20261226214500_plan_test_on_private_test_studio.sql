-- Plan test on for the owner's private live test studio (coordinator, 26 Dec 2026).
--
-- Feature 'platform:plan.test' is opt_in: only a tenant override turns it on, and
-- /platform/features has no switch for it yet (fix follows). This shows
-- "Your OpalSwift plan" (₪1 test amounts) to ONE studio, by id: the private test
-- studio created 26 Dec 2026 21:35:29Z. Re-running is harmless.
-- Refuses to touch the three existing studios. Expected: 1 row, else it rolls back.
DO $$
DECLARE
  v_tenant constant uuid := 'ebf2da3c-42a6-4004-bacd-723124cac101';
  v_rows int;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM feature_definitions WHERE key = 'platform:plan.test') THEN
    RAISE EXCEPTION 'plan_test_on: feature platform:plan.test not in prod';
  END IF;
  IF EXISTS (SELECT 1 FROM tenants WHERE id = v_tenant
             AND subdomain IN ('creativeballet', 'saraduncanphotography', 'hq')) THEN
    RAISE EXCEPTION 'plan_test_on: refusing an existing studio';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM tenants WHERE id = v_tenant AND created_at >= '2026-12-26 21:00:00+00') THEN
    RAISE EXCEPTION 'plan_test_on: test studio not found';
  END IF;

  INSERT INTO tenant_feature_overrides (tenant_id, feature_key, is_enabled, set_by, note)
  VALUES (v_tenant, 'platform:plan.test', true, 'operator', 'Plan test: private live test studio (26 Dec 2026)')
  ON CONFLICT (tenant_id, feature_key)
  DO UPDATE SET is_enabled = true, set_by = 'operator', note = EXCLUDED.note, updated_at = now();
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows <> 1 THEN
    RAISE EXCEPTION 'plan_test_on: % rows, expected 1', v_rows;
  END IF;
  RAISE NOTICE 'plan_test_on: switched on for 1 studio';
END $$;
