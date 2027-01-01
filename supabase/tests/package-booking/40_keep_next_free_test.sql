-- "Keep the times next to a booking free" (owner, 1 Jan 2027). Fixture: 30_ already run (studio
-- "photo", its 20-minute package bookable, no notice, no dates).
SET client_min_messages = notice;

DO $$
DECLARE
  v_studio UUID := 'a0000000-0000-4000-8000-000000000001';
  v_pkg    UUID := 'e0000000-0000-4000-8000-000000000001';
  v_day    DATE := (now() AT TIME ZONE 'Asia/Jerusalem')::date + 10;
  v_person UUID;
  v_times  TEXT;
  r        RECORD;
BEGIN
  IF (SELECT column_default FROM information_schema.columns
      WHERE table_name = 'tenant_scheduling_settings' AND column_name = 'keep_next_free') <> 'false' THEN
    RAISE EXCEPTION 'FAIL the setting must be off for every studio';
  END IF;

  -- 10:00 to 12:00 on every day, 20-minute calls, no gap: 10:00, 10:20 ... 11:40.
  DELETE FROM tenant_scheduling_hours WHERE tenant_id = v_studio;
  INSERT INTO tenant_scheduling_hours (tenant_id, day_of_week, start_time, end_time, is_active)
  SELECT v_studio, d, '10:00', '12:00', true FROM generate_series(0, 6) d;
  UPDATE tenant_scheduling_settings SET buffer_mins = 0, max_per_day = NULL, advance_notice_hrs = 0,
    bookable_from = NULL, bookable_until = NULL, keep_next_free = false
  WHERE tenant_id = v_studio;
  UPDATE offerings SET duration_mins = 20 WHERE id = v_pkg;

  INSERT INTO people (tenant_id, name, email) VALUES (v_studio, 'Next', 'next@x.test') RETURNING id INTO v_person;
  INSERT INTO engagements (tenant_id, person_id, offering_id, status, booked_starts_at, booked_ends_at)
  VALUES (v_studio, v_person, v_pkg, 'active',
    (v_day + time '10:40') AT TIME ZONE 'Asia/Jerusalem', (v_day + time '11:00') AT TIME ZONE 'Asia/Jerusalem');

  -- Off: only the booked time goes.
  SELECT string_agg(to_char(starts_at AT TIME ZONE 'Asia/Jerusalem', 'HH24:MI'), ' ' ORDER BY starts_at) INTO v_times
  FROM get_available_slots('photo', v_pkg, v_day);
  IF v_times <> '10:00 10:20 11:00 11:20 11:40' THEN RAISE EXCEPTION 'FAIL off changed the times: %', v_times; END IF;

  -- On: the time before and after go too.
  UPDATE tenant_scheduling_settings SET keep_next_free = true WHERE tenant_id = v_studio;
  SELECT string_agg(to_char(starts_at AT TIME ZONE 'Asia/Jerusalem', 'HH24:MI'), ' ' ORDER BY starts_at) INTO v_times
  FROM get_available_slots('photo', v_pkg, v_day);
  IF v_times <> '10:00 11:20 11:40' THEN RAISE EXCEPTION 'FAIL the times next to a booking are offered: %', v_times; END IF;

  -- Taking the time next to it is refused, not only hidden.
  BEGIN
    PERFORM create_scheduling_hold('photo', v_pkg,
      (v_day + time '11:00') AT TIME ZONE 'Asia/Jerusalem', (v_day + time '11:20') AT TIME ZONE 'Asia/Jerusalem', 'Test', 'test@x.test');
    RAISE EXCEPTION 'FAIL a hold next to a booking was taken';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE '%slot no longer available%' THEN RAISE; END IF;
  END;

  -- A hold keeps its neighbours free too, so two people can't take times side by side.
  SELECT * INTO r FROM create_scheduling_hold('photo', v_pkg,
    (v_day + time '11:20') AT TIME ZONE 'Asia/Jerusalem', (v_day + time '11:40') AT TIME ZONE 'Asia/Jerusalem', 'Test', 'test@x.test');
  IF r.hold_id IS NULL THEN RAISE EXCEPTION 'FAIL a free time could not be held'; END IF;
  SELECT string_agg(to_char(starts_at AT TIME ZONE 'Asia/Jerusalem', 'HH24:MI'), ' ' ORDER BY starts_at) INTO v_times
  FROM get_available_slots('photo', v_pkg, v_day);
  IF v_times <> '10:00' THEN RAISE EXCEPTION 'FAIL the times next to a hold are offered: %', v_times; END IF;
  BEGIN
    PERFORM create_scheduling_hold('photo', v_pkg,
      (v_day + time '11:40') AT TIME ZONE 'Asia/Jerusalem', (v_day + time '12:00') AT TIME ZONE 'Asia/Jerusalem', 'Test', 'test@x.test');
    RAISE EXCEPTION 'FAIL a hold next to a hold was taken';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE '%slot no longer available%' THEN RAISE; END IF;
  END;

  -- A cancelled booking gives its neighbours back.
  UPDATE scheduling_holds SET released_at = now() WHERE id = r.hold_id;
  UPDATE engagements SET status = 'cancelled' WHERE person_id = v_person;
  IF (SELECT count(*) FROM get_available_slots('photo', v_pkg, v_day)) <> 6 THEN
    RAISE EXCEPTION 'FAIL a cancelled booking still keeps times';
  END IF;
  RAISE NOTICE 'ok  the times next to a booking or hold stay free when the studio asks';
END $$;

-- A hold takes only a time the booking page offers: never inside the gap between appointments,
-- off the studio's hours, or off the times it steps through (reported 1 Jan 2027).
DO $$
DECLARE
  v_studio UUID := 'a0000000-0000-4000-8000-000000000001';
  v_pkg    UUID := 'e0000000-0000-4000-8000-000000000001';
  v_day    DATE := (now() AT TIME ZONE 'Asia/Jerusalem')::date + 11;
  r        RECORD;
  v_start  TIME;
BEGIN
  -- 20-minute calls with a 10-minute gap: 10:00, 10:30, 11:00, 11:30.
  UPDATE tenant_scheduling_settings SET buffer_mins = 10, keep_next_free = false WHERE tenant_id = v_studio;
  SELECT * INTO r FROM create_scheduling_hold('photo', v_pkg,
    (v_day + time '10:00') AT TIME ZONE 'Asia/Jerusalem', (v_day + time '10:20') AT TIME ZONE 'Asia/Jerusalem', 'Test', 'test@x.test');
  IF r.hold_id IS NULL THEN RAISE EXCEPTION 'FAIL an offered time could not be held'; END IF;
  FOREACH v_start IN ARRAY ARRAY[time '10:20', time '10:10', time '09:00', time '11:50'] LOOP
    BEGIN
      PERFORM create_scheduling_hold('photo', v_pkg,
        (v_day + v_start) AT TIME ZONE 'Asia/Jerusalem', (v_day + v_start + interval '20 min') AT TIME ZONE 'Asia/Jerusalem', 'Test', 'test@x.test');
      RAISE EXCEPTION 'FAIL a time the page does not offer was held: %', v_start;
    EXCEPTION WHEN OTHERS THEN
      IF SQLERRM NOT LIKE '%slot no longer available%' THEN RAISE; END IF;
    END;
  END LOOP;
  -- A longer time than the package is refused too.
  BEGIN
    PERFORM create_scheduling_hold('photo', v_pkg,
      (v_day + time '10:30') AT TIME ZONE 'Asia/Jerusalem', (v_day + time '11:30') AT TIME ZONE 'Asia/Jerusalem', 'Test', 'test@x.test');
    RAISE EXCEPTION 'FAIL a time longer than the package was held';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE '%slot no longer available%' THEN RAISE; END IF;
  END;
  UPDATE tenant_scheduling_settings SET buffer_mins = 0 WHERE tenant_id = v_studio;
  RAISE NOTICE 'ok  a hold takes only a time the booking page offers';
END $$;

-- HQ's plan (1 Jan 2027): 15-minute calls, no gap, the tick on. Booking 10:15 closes 10:00 and
-- 10:30, and nothing else.
DO $$
DECLARE
  v_studio UUID := 'a0000000-0000-4000-8000-000000000001';
  v_pkg    UUID := 'e0000000-0000-4000-8000-000000000001';
  v_day    DATE := (now() AT TIME ZONE 'Asia/Jerusalem')::date + 12;
  v_times  TEXT;
  r        RECORD;
BEGIN
  UPDATE offerings SET duration_mins = 15 WHERE id = v_pkg;
  UPDATE tenant_scheduling_settings SET buffer_mins = 0, keep_next_free = true WHERE tenant_id = v_studio;
  SELECT * INTO r FROM create_scheduling_hold('photo', v_pkg,
    (v_day + time '10:15') AT TIME ZONE 'Asia/Jerusalem', (v_day + time '10:30') AT TIME ZONE 'Asia/Jerusalem', 'Test', 'test@x.test');
  SELECT string_agg(to_char(starts_at AT TIME ZONE 'Asia/Jerusalem', 'HH24:MI'), ' ' ORDER BY starts_at) INTO v_times
  FROM get_available_slots('photo', v_pkg, v_day);
  IF v_times <> '10:45 11:00 11:15 11:30 11:45' THEN RAISE EXCEPTION 'FAIL 15-minute calls around 10:15: %', v_times; END IF;
  UPDATE scheduling_holds SET released_at = now() WHERE id = r.hold_id;
  UPDATE offerings SET duration_mins = 20 WHERE id = v_pkg;
  RAISE NOTICE 'ok  15-minute calls: booking 10:15 closes 10:00 and 10:30 only';
END $$;

-- Two people asking for the same time: holds are taken one at a time under the studio's lock, so
-- the second ask sees the first hold and is refused (with the tick off too).
DO $$
DECLARE
  v_studio UUID := 'a0000000-0000-4000-8000-000000000001';
  v_pkg    UUID := 'e0000000-0000-4000-8000-000000000001';
  v_day    DATE := (now() AT TIME ZONE 'Asia/Jerusalem')::date + 13;
  r        RECORD;
BEGIN
  UPDATE tenant_scheduling_settings SET buffer_mins = 0, keep_next_free = false WHERE tenant_id = v_studio;
  SELECT * INTO r FROM create_scheduling_hold('photo', v_pkg,
    (v_day + time '10:20') AT TIME ZONE 'Asia/Jerusalem', (v_day + time '10:40') AT TIME ZONE 'Asia/Jerusalem', 'First', 'first@x.test');
  IF r.hold_id IS NULL THEN RAISE EXCEPTION 'FAIL the first ask was refused'; END IF;
  BEGIN
    PERFORM create_scheduling_hold('photo', v_pkg,
      (v_day + time '10:20') AT TIME ZONE 'Asia/Jerusalem', (v_day + time '10:40') AT TIME ZONE 'Asia/Jerusalem', 'Second', 'second@x.test');
    RAISE EXCEPTION 'FAIL the same time was held twice';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE '%slot no longer available%' THEN RAISE; END IF;
  END;
  IF (SELECT count(*) FROM scheduling_holds WHERE tenant_id = v_studio AND released_at IS NULL
        AND starts_at = (v_day + time '10:20') AT TIME ZONE 'Asia/Jerusalem') <> 1 THEN
    RAISE EXCEPTION 'FAIL more than one hold on the time';
  END IF;
  RAISE NOTICE 'ok  two asks for one time: the second is refused';
END $$;
