-- Test a real OpalSwift subscription on the live site before launch (owner asked, 24 Dec 2026).
--
-- For ONE test studio, made by the platform owner in Platform > New studio with the web
-- address "opalswifttest" (change the subdomain below, in all three places, if she picked another):
--   * a 14-day free trial (tenants.trial_ends_at), like a studio that signs itself up;
--   * feature 'platform:plan.test' on (migration 20261224201100), so it sees "Your OpalSwift
--     plan" while prices are off. Its plan payments are test amounts of ₪1, through HQ's Takbull.
-- Every other studio is unchanged.
--
-- Run only after the release with the launch set is live (the feature row and the trial columns
-- must exist; otherwise this raises and nothing changes). Re-running is harmless.
-- Guards: the studio exists, was made by the platform owner, is not one of the three live
-- studios, and has no OpalSwift plan yet.
-- Expected: DO, UPDATE 1, DO.

DO $$
DECLARE
  v_tenant uuid;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM feature_definitions WHERE key = 'platform:plan.test') THEN
    RAISE EXCEPTION 'plan_test_studio: feature platform:plan.test not in prod yet (release the launch set first)';
  END IF;
  SELECT id INTO v_tenant FROM tenants
   WHERE subdomain = 'opalswifttest'
     AND subdomain NOT IN ('hq', 'creativeballet', 'saraduncanphotography')
     AND signup_source = 'operator';
  IF v_tenant IS NULL THEN
    RAISE EXCEPTION 'plan_test_studio: no operator-made studio "opalswifttest"';
  END IF;
  IF EXISTS (SELECT 1 FROM studio_subscriptions WHERE tenant_id = v_tenant AND card_token_enc IS NOT NULL) THEN
    RAISE EXCEPTION 'plan_test_studio: this studio already has a plan';
  END IF;

  INSERT INTO tenant_feature_overrides (tenant_id, feature_key, is_enabled, set_by, note)
  VALUES (v_tenant, 'platform:plan.test', true, 'operator', 'Subscription test before launch (24 Dec 2026)')
  ON CONFLICT (tenant_id, feature_key)
  DO UPDATE SET is_enabled = true, set_by = 'operator', note = EXCLUDED.note, updated_at = now();
END $$;

UPDATE tenants
   SET trial_ends_at = now() + interval '14 days'
 WHERE subdomain = 'opalswifttest'
   AND signup_source = 'operator';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM tenants t
      JOIN tenant_feature_overrides o ON o.tenant_id = t.id AND o.feature_key = 'platform:plan.test' AND o.is_enabled
     WHERE t.subdomain = 'opalswifttest' AND t.trial_ends_at > now()
  ) THEN RAISE EXCEPTION 'plan_test_studio: test studio not set up'; END IF;
  RAISE NOTICE 'plan_test_studio: trial and plan test switched on for 1 studio';
END $$;
