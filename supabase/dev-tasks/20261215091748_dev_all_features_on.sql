-- DEV ONLY (run by the dev-task workflow on the dev project, never on prod).
--
-- Owner ask (15 Dec 2026): nothing is switched off on dev, because dev is where everything gets
-- tested. Starts with Ask OpalSwift (platform:assistant.help) for her demo today.
--
-- Turns every current, non-deprecated feature ON for every dev studio, through
-- tenant_feature_overrides (set_by 'operator'). A feature limited to one kind of studio
-- (skin_restriction) is only switched on for studios of that kind.
--
-- Left as they are on purpose (they would break dev, not test it):
--   platform:admin.super     would make every studio owner a platform owner
--   billing:takbull_testing  test-mode switch for card payments
--   billing:payments.grow    old payment provider, being retired
--   comms:otp.sms, comms:otp.whatsapp, comms:reminders.voice
--                            no SMS/WhatsApp/voice sender is set up on dev, so they only fail
--
-- Idempotent: safe to re-run (a new file is needed to run it again).
DO $$
DECLARE
  v_rows int;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM feature_definitions WHERE key = 'platform:assistant.help') THEN
    RAISE EXCEPTION 'dev_all_features_on: platform:assistant.help missing on dev';
  END IF;

  INSERT INTO tenant_feature_overrides (tenant_id, feature_key, is_enabled, set_by, note)
  SELECT t.id, f.key, true, 'operator', 'Dev: everything on (owner, 15 Dec 2026)'
  FROM tenants t
  CROSS JOIN feature_definitions f
  WHERE f.deprecated_at IS NULL
    AND (f.skin_restriction IS NULL OR f.skin_restriction = t.skin)
    AND f.key NOT IN (
      'platform:admin.super',
      'billing:takbull_testing',
      'billing:payments.grow',
      'comms:otp.sms',
      'comms:otp.whatsapp',
      'comms:reminders.voice'
    )
  ON CONFLICT (tenant_id, feature_key)
  DO UPDATE SET is_enabled = true, set_by = 'operator', note = EXCLUDED.note, updated_at = now();
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  RAISE NOTICE 'dev_all_features_on: % studio-feature switches set on', v_rows;
END $$;
