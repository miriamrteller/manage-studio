-- OpalSwift's own studio (hq): free 15-minute calls, booked online (owner, 1 Jan 2027).
-- Monday 4 to Thursday 7 January 2027, 10:00 to 14:00, with 15 minutes free before and after each
-- call: times are offered every half hour, 10:00 to 13:30. At least 2 hours ahead.
-- No studio but hq is touched. Refuses when hq already has booking settings or hours, so nothing
-- set by hand is replaced. Expects: 1 tenant, 1 settings row, 4 hours rows and 1 package.
-- To undo: switch off online booking in hq's Booking settings.
DO $$
DECLARE
  v_call constant uuid := 'b31a4a7d-78d8-4ae4-a974-d206505e78b7';
  v_hq   uuid;
  v_rows int;
BEGIN
  SELECT id INTO v_hq FROM tenants WHERE subdomain = 'hq';
  IF v_hq IS NULL THEN
    RAISE EXCEPTION 'hq_calls: no hq';
  END IF;
  IF EXISTS (SELECT 1 FROM tenant_scheduling_settings WHERE tenant_id = v_hq)
     OR EXISTS (SELECT 1 FROM tenant_scheduling_hours WHERE tenant_id = v_hq) THEN
    RAISE EXCEPTION 'hq_calls: hq already has booking settings';
  END IF;

  UPDATE tenants SET client_booking = true WHERE id = v_hq;
  INSERT INTO tenant_scheduling_settings (tenant_id, is_booking_enabled, slot_duration_mins, buffer_mins, advance_notice_hrs, booking_window_days, bookable_from, bookable_until)
  VALUES (v_hq, true, 15, 15, 2, 14, DATE '2027-01-04', DATE '2027-01-07');
  INSERT INTO tenant_scheduling_hours (tenant_id, day_of_week, start_time, end_time)
  SELECT v_hq, d, TIME '10:00', TIME '14:00' FROM generate_series(1, 4) d;
  INSERT INTO offerings (id, tenant_id, name, offering_type, duration_mins, price_minor, currency, is_public, online_booking, status, booking_texts)
  VALUES (v_call, v_hq, 'Free 15-minute call', 'appointment', 15, 0, 'ILS', true, true, 'active',
          '{"name": {"en": "Free 15-minute call", "he": "שיחה של 15 דקות בחינם"}}');

  SELECT count(*) INTO v_rows FROM generate_series(DATE '2027-01-04', DATE '2027-01-07', interval '1 day') d
    CROSS JOIN LATERAL get_available_slots('hq', v_call, d::date);
  -- 8 a day, fewer for times already past when this runs.
  IF v_rows NOT BETWEEN 1 AND 32 THEN
    RAISE EXCEPTION 'hq_calls: % times offered, expected up to 32', v_rows;
  END IF;
END $$;
