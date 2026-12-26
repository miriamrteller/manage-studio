-- =============================================================================
-- Test a real OpalSwift subscription on the live site before launch.
--
--   * Feature 'platform:plan.test', profile_gate 'opt_in': off for every studio
--     until the platform owner switches it on for one studio (Platform > Features).
--   * While prices are off (PLATFORM_PRICES_LIVE in packages/shared/src/platformPlan.ts),
--     that studio sees "Your OpalSwift plan" and pays test amounts of ₪1, so the whole
--     subscription (first payment, saved card, monthly repeat) can be tried with real money.
--     Every other studio sees nothing new.
--
-- ADDITIVE MIGRATION: one feature_definitions row.
-- DEPENDENCIES: 20261104171055 (feature_definitions.profile_gate)
-- =============================================================================

INSERT INTO feature_definitions (key, description, tier_minimum, skin_restriction, profile_gate) VALUES
  ('platform:plan.test', 'Show the OpalSwift plan page to this studio before prices go live (₪1 test charges)', 'essential', NULL, 'opt_in')
ON CONFLICT (key) DO NOTHING;
UPDATE feature_definitions SET profile_gate = 'opt_in' WHERE key = 'platform:plan.test';
