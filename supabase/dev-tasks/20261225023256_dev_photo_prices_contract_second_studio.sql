-- DEV ONLY (run by the dev-task workflow on the dev project, never on prod).
--
-- More test data for the client journey checks (apps/web/e2e/journeys, "money" tests):
--   photographer  photo shop prices (₪20 a photo, ₪300 for all), so a photo order can reach Pay;
--                 an active test contract, so "Sign now" works (only if it has none active)
--   therapist     the same bookable package with a 30% deposit as 20261225011532 gave
--                 velvetbeauty, plus booking hours, so one made-up person can book and reach Pay
--                 at two studios
--
-- Made-up data only; the contract text is a dev test, not legal wording. A studio missing on
-- dev is skipped. Idempotent: fixed ids, ON CONFLICT, NOT EXISTS.
DO $$
DECLARE
  v_photo UUID := (SELECT id FROM tenants WHERE subdomain = 'photographer');
  v_ther  UUID := (SELECT id FROM tenants WHERE subdomain = 'therapist');
  v_text  TEXT := 'Test contract (dev website only, not a real contract).' || chr(10) ||
                  'חוזה בדיקה (אתר פיתוח בלבד, לא חוזה אמיתי).';
BEGIN
  IF v_photo IS NOT NULL THEN
    INSERT INTO tenant_photo_shop_settings (tenant_id, price_per_photo_minor, all_photos_price_minor)
    VALUES (v_photo, 2000, 30000)
    ON CONFLICT (tenant_id) DO UPDATE SET
      price_per_photo_minor = COALESCE(tenant_photo_shop_settings.price_per_photo_minor, 2000),
      all_photos_price_minor = COALESCE(tenant_photo_shop_settings.all_photos_price_minor, 30000);

    IF NOT EXISTS (SELECT 1 FROM consent_templates c WHERE c.tenant_id = v_photo AND c.status = 'active') THEN
      INSERT INTO consent_templates (id, tenant_id, name, content, version, version_hash, status)
      VALUES ('de000000-0000-4000-8000-00000000c001', v_photo, 'Test contract', v_text, 1,
              encode(sha256(convert_to(v_text, 'UTF8')), 'hex'), 'active')
      ON CONFLICT (id) DO NOTHING;
    END IF;
    RAISE NOTICE 'photographer: photo prices and contract ready';
  END IF;

  IF v_ther IS NOT NULL THEN
    INSERT INTO tenant_scheduling_settings (tenant_id, is_booking_enabled)
    VALUES (v_ther, true)
    ON CONFLICT (tenant_id) DO UPDATE SET is_booking_enabled = true;

    IF NOT EXISTS (SELECT 1 FROM tenant_scheduling_hours h WHERE h.tenant_id = v_ther AND h.is_active) THEN
      INSERT INTO tenant_scheduling_hours (tenant_id, day_of_week, start_time, end_time, is_active)
      SELECT v_ther, d, '09:00', '17:00', true FROM generate_series(0, 4) AS d;
    END IF;

    INSERT INTO offerings (
      id, tenant_id, season_id, category_id, name, offering_type, duration_mins,
      day_of_week, start_time, end_time, min_age, max_age,
      max_capacity, price_minor, currency, delivery_mode, billing_mode, billing_interval,
      is_public, status, online_booking, price_display, booking_deposit, deposit_percent
    )
    VALUES (
      'de000000-0000-4000-8000-00000000b003', v_ther, NULL, NULL, 'Test session (1 hour)', 'appointment', 60,
      NULL, NULL, NULL, NULL, NULL,
      1, 20000, 'ILS', 'scheduled', 'one_time', NULL,
      true, 'active', true, 'show', true, 30
    )
    ON CONFLICT (id) DO UPDATE SET status = 'active', is_public = true, online_booking = true, booking_deposit = true;
    RAISE NOTICE 'therapist: bookable deposit package ready';
  END IF;
END $$;
