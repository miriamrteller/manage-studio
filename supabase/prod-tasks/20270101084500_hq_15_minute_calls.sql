-- OpalSwift's own studio (hq): free 15-minute calls, booked online (owner, 1 Jan 2027).
-- Monday 4 to Thursday 7 January 2027, 10:00 to 14:00, at least 2 hours ahead. Times are offered
-- every 15 minutes, and a booking also closes the time before it and the time after it
-- (keep_next_free). It is also HQ's set-up call, so a founder's invitation has a booking link.
-- Needs migration 20270101075500 (keep_next_free) live: without it this stops and changes nothing.
-- No studio but hq is touched. Refuses when hq already has booking settings or hours, or a set-up
-- call, so nothing set by hand is replaced.
-- Expected counts, in order: DO (checks), UPDATE 1 (online booking on), INSERT 1 (settings),
-- INSERT 4 (hours), INSERT 1 (the call), INSERT 1 (set-up call), DO (founders' free codes), and
-- 64 rows returned (times offered: 16 a day, fewer for times already past), DO (stops if none).
-- To undo: switch off online booking in hq's Booking settings, and choose no set-up call in
-- Platform, Billing.
DO $$
DECLARE
  v_hq uuid;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'tenant_scheduling_settings' AND column_name = 'keep_next_free'
  ) THEN
    RAISE EXCEPTION 'hq_calls: "Keep the times next to a booking free" is not live yet, run this after the release';
  END IF;
  SELECT id INTO v_hq FROM tenants WHERE subdomain = 'hq';
  IF v_hq IS NULL THEN
    RAISE EXCEPTION 'hq_calls: no hq';
  END IF;
  IF EXISTS (SELECT 1 FROM tenant_scheduling_settings WHERE tenant_id = v_hq)
     OR EXISTS (SELECT 1 FROM tenant_scheduling_hours WHERE tenant_id = v_hq) THEN
    RAISE EXCEPTION 'hq_calls: hq already has booking settings';
  END IF;
  IF EXISTS (SELECT 1 FROM platform_setup_calls) THEN
    RAISE EXCEPTION 'hq_calls: hq already has a set-up call';
  END IF;
END $$;

-- Online booking on.
UPDATE tenants SET client_booking = true WHERE subdomain = 'hq';

-- 15 minutes, no gap, the times next to a booking kept free, 4 to 7 January.
INSERT INTO tenant_scheduling_settings (tenant_id, is_booking_enabled, slot_duration_mins, buffer_mins, keep_next_free, advance_notice_hrs, booking_window_days, bookable_from, bookable_until)
SELECT id, true, 15, 0, true, 2, 14, DATE '2027-01-04', DATE '2027-01-07' FROM tenants WHERE subdomain = 'hq';

-- Monday to Thursday, 10:00 to 14:00.
INSERT INTO tenant_scheduling_hours (tenant_id, day_of_week, start_time, end_time)
SELECT t.id, d, TIME '10:00', TIME '14:00' FROM tenants t CROSS JOIN generate_series(1, 4) d WHERE t.subdomain = 'hq';

-- The free call.
INSERT INTO offerings (id, tenant_id, name, offering_type, duration_mins, price_minor, currency, is_public, online_booking, status, booking_texts)
SELECT 'b31a4a7d-78d8-4ae4-a974-d206505e78b7', id, 'Free 15-minute call', 'appointment', 15, 0, 'ILS', true, true, 'active',
       '{"name": {"en": "Free 15-minute call", "he": "שיחה של 15 דקות בחינם"}}'
FROM tenants WHERE subdomain = 'hq';

-- It is the set-up call too, as save_platform_setup_call does (only the signed-in owner can call that).
INSERT INTO platform_setup_calls (offering_id) VALUES ('b31a4a7d-78d8-4ae4-a974-d206505e78b7');
DO $$ BEGIN PERFORM private.sync_founder_coupons(); END $$;

-- The times offered.
SELECT s.starts_at FROM generate_series(DATE '2027-01-04', DATE '2027-01-07', interval '1 day') d
  CROSS JOIN LATERAL get_available_slots('hq', 'b31a4a7d-78d8-4ae4-a974-d206505e78b7', d::date) s;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM generate_series(DATE '2027-01-04', DATE '2027-01-07', interval '1 day') d
      CROSS JOIN LATERAL get_available_slots('hq', 'b31a4a7d-78d8-4ae4-a974-d206505e78b7', d::date)
  ) THEN
    RAISE EXCEPTION 'hq_calls: no times offered';
  END IF;
END $$;
