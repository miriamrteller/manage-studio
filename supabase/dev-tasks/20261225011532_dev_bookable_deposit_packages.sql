-- DEV ONLY (run by the dev-task workflow on the dev project, never on prod).
--
-- Test data for the client journey checks (apps/web/e2e/journeys, "money" tests): two dev
-- studios get one bookable package that takes a deposit when it is booked, and booking hours,
-- so a made-up client can go from /book all the way to the Pay button, and the studio owner can
-- make a project from the package (deposit link, photo order, contract).
--
--   velvetbeauty  (appointments)  and  photographer  (projects)
--   package "Test session (1 hour)", ₪200, deposit 30% at booking, public, active
--   booking on; Sunday to Thursday 09:00-17:00, only where the studio has no hours yet
--
-- Made-up data only. A studio missing on dev is skipped. Idempotent: fixed ids, ON CONFLICT.
DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT t.id AS tenant_id, t.subdomain, v.offering_id
    FROM tenants t
    JOIN (VALUES
      ('velvetbeauty', 'de000000-0000-4000-8000-00000000b001'::uuid),
      ('photographer', 'de000000-0000-4000-8000-00000000b002'::uuid)
    ) AS v(subdomain, offering_id) ON v.subdomain = t.subdomain
  LOOP
    INSERT INTO tenant_scheduling_settings (tenant_id, is_booking_enabled)
    VALUES (r.tenant_id, true)
    ON CONFLICT (tenant_id) DO UPDATE SET is_booking_enabled = true;

    IF NOT EXISTS (SELECT 1 FROM tenant_scheduling_hours h WHERE h.tenant_id = r.tenant_id AND h.is_active) THEN
      INSERT INTO tenant_scheduling_hours (tenant_id, day_of_week, start_time, end_time, is_active)
      SELECT r.tenant_id, d, '09:00', '17:00', true FROM generate_series(0, 4) AS d;
    END IF;

    INSERT INTO offerings (
      id, tenant_id, season_id, category_id, name, offering_type, duration_mins,
      day_of_week, start_time, end_time, min_age, max_age,
      max_capacity, price_minor, currency, delivery_mode, billing_mode, billing_interval,
      is_public, status, online_booking, price_display, booking_deposit, deposit_percent
    )
    VALUES (
      r.offering_id, r.tenant_id, NULL, NULL, 'Test session (1 hour)', 'appointment', 60,
      NULL, NULL, NULL, NULL, NULL,
      1, 20000, 'ILS', 'scheduled', 'one_time', NULL,
      true, 'active', true, 'show', true, 30
    )
    ON CONFLICT (id) DO UPDATE SET status = 'active', is_public = true, online_booking = true, booking_deposit = true;

    RAISE NOTICE 'bookable deposit package ready at %', r.subdomain;
  END LOOP;
END $$;
