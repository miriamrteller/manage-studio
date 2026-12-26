-- Private live test (coordinator, 26 Dec 2026): is a self-serve studio gated by payment?
--
-- For ONE studio, by id: the owner's private test studio created 26 Dec 2026 21:35:29Z.
--  1. Turns 'platform:plan.test' on (opt_in; /platform/features has no switch for it yet),
--     so "Your OpalSwift plan" shows with the ₪1 test amounts.
--  2. Ends its free trial now, as a real trial end would: trial_ends_at = now() - 5 minutes (owner asked),
--     bookings_close_at = 14 days after that (TRIAL_GRACE_DAYS, platformPlan.ts).
-- The admin pages then show "Your free trial has ended" with the plan (TrialEndedGate).
-- Refuses the three existing studios. Expects exactly 1 row for each step, else rolls back.
DO $$
DECLARE
  v_tenant constant uuid := 'ebf2da3c-42a6-4004-bacd-723124cac101';
  v_rows int;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM feature_definitions WHERE key = 'platform:plan.test') THEN
    RAISE EXCEPTION 'plan_test_trial_ended: feature platform:plan.test not in prod';
  END IF;
  IF EXISTS (SELECT 1 FROM tenants WHERE id = v_tenant
             AND subdomain IN ('creativeballet', 'saraduncanphotography', 'hq')) THEN
    RAISE EXCEPTION 'plan_test_trial_ended: refusing an existing studio';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM tenants WHERE id = v_tenant
                 AND created_at >= '2026-12-26 21:00:00+00' AND trial_ends_at IS NOT NULL) THEN
    RAISE EXCEPTION 'plan_test_trial_ended: test studio with a trial not found';
  END IF;

  INSERT INTO tenant_feature_overrides (tenant_id, feature_key, is_enabled, set_by, note)
  VALUES (v_tenant, 'platform:plan.test', true, 'operator', 'Plan test: private live test studio (26 Dec 2026)')
  ON CONFLICT (tenant_id, feature_key)
  DO UPDATE SET is_enabled = true, set_by = 'operator', note = EXCLUDED.note, updated_at = now();
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows <> 1 THEN
    RAISE EXCEPTION 'plan_test_trial_ended: plan test % rows, expected 1', v_rows;
  END IF;

  UPDATE tenants
     SET trial_ends_at = now() - interval '5 minutes',
         bookings_close_at = now() - interval '5 minutes' + interval '14 days'
   WHERE id = v_tenant;
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows <> 1 THEN
    RAISE EXCEPTION 'plan_test_trial_ended: trial end % rows, expected 1', v_rows;
  END IF;
  RAISE NOTICE 'plan_test_trial_ended: plan test on and trial ended for 1 studio';
END $$;
