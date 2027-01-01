-- A booking can move to the time right next to itself when the studio keeps the times next to a
-- booking free (follow-up, 1 Jan 2027). Fixture: 30_ and 40_ already run (studio "photo", its
-- package bookable, no notice, no dates, 10:00 to 12:00 every day).
SET client_min_messages = notice;

DO $$
DECLARE
  v_studio UUID := 'a0000000-0000-4000-8000-000000000001';
  v_pkg    UUID := 'e0000000-0000-4000-8000-000000000001';
  v_day    DATE := (now() AT TIME ZONE 'Asia/Jerusalem')::date + 15;
  v_person UUID;
  v_mine   UUID;
  v_times  TEXT;
BEGIN
  -- HQ's plan: 15-minute calls, no gap, the tick on.
  UPDATE offerings SET duration_mins = 15 WHERE id = v_pkg;
  UPDATE tenant_scheduling_settings SET buffer_mins = 0, max_per_day = NULL, keep_next_free = true
  WHERE tenant_id = v_studio;

  INSERT INTO people (tenant_id, name, email) VALUES (v_studio, 'Mover', 'mover@x.test') RETURNING id INTO v_person;
  INSERT INTO engagements (tenant_id, person_id, offering_id, status, booked_starts_at, booked_ends_at)
  VALUES (v_studio, v_person, v_pkg, 'active',
    (v_day + time '10:15') AT TIME ZONE 'Asia/Jerusalem', (v_day + time '10:30') AT TIME ZONE 'Asia/Jerusalem')
  RETURNING id INTO v_mine;
  -- Someone else at 11:15: their neighbours stay closed for the move too.
  INSERT INTO engagements (tenant_id, person_id, offering_id, status, booked_starts_at, booked_ends_at)
  VALUES (v_studio, v_person, v_pkg, 'active',
    (v_day + time '11:15') AT TIME ZONE 'Asia/Jerusalem', (v_day + time '11:30') AT TIME ZONE 'Asia/Jerusalem');

  -- The Book page: both bookings close the times either side.
  SELECT string_agg(to_char(starts_at AT TIME ZONE 'Asia/Jerusalem', 'HH24:MI'), ' ' ORDER BY starts_at) INTO v_times
  FROM get_available_slots('photo', v_pkg, v_day);
  IF v_times <> '10:45 11:45' THEN RAISE EXCEPTION 'FAIL the Book page times changed: %', v_times; END IF;

  -- Moving the 10:15 booking: its own time and the times next to it are free for it.
  SELECT string_agg(to_char(starts_at AT TIME ZONE 'Asia/Jerusalem', 'HH24:MI'), ' ' ORDER BY starts_at) INTO v_times
  FROM get_available_slots_moving('photo', v_pkg, v_day, v_mine);
  IF v_times <> '10:00 10:15 10:30 10:45 11:45' THEN RAISE EXCEPTION 'FAIL moving next to itself: %', v_times; END IF;

  -- NULL leaves nothing out: the same as the Book page.
  IF (SELECT count(*) FROM get_available_slots_moving('photo', v_pkg, v_day, NULL)) <> 2 THEN
    RAISE EXCEPTION 'FAIL NULL left a booking out';
  END IF;

  -- Its own hold doesn't block it either; anyone else's still does.
  INSERT INTO scheduling_holds (tenant_id, offering_id, engagement_id, starts_at, ends_at, expires_at, client_name, client_email)
  VALUES (v_studio, v_pkg, v_mine, (v_day + time '10:15') AT TIME ZONE 'Asia/Jerusalem',
    (v_day + time '10:30') AT TIME ZONE 'Asia/Jerusalem', now() + interval '10 min', 'Mover', 'mover@x.test');
  IF (SELECT count(*) FROM get_available_slots_moving('photo', v_pkg, v_day, v_mine)) <> 5 THEN
    RAISE EXCEPTION 'FAIL the booking''s own hold blocks its move';
  END IF;

  -- The daily limit doesn't count the booking being moved.
  UPDATE tenant_scheduling_settings SET max_per_day = 2 WHERE tenant_id = v_studio;
  IF (SELECT count(*) FROM get_available_slots('photo', v_pkg, v_day)) <> 0 THEN
    RAISE EXCEPTION 'FAIL the daily limit is not kept';
  END IF;
  IF (SELECT count(*) FROM get_available_slots_moving('photo', v_pkg, v_day, v_mine)) <> 5 THEN
    RAISE EXCEPTION 'FAIL the daily limit counts the booking being moved';
  END IF;

  DELETE FROM scheduling_holds WHERE engagement_id = v_mine;
  UPDATE engagements SET status = 'cancelled' WHERE person_id = v_person;
  UPDATE tenant_scheduling_settings SET max_per_day = NULL, keep_next_free = false WHERE tenant_id = v_studio;
  UPDATE offerings SET duration_mins = 20 WHERE id = v_pkg;
  RAISE NOTICE 'ok  a booking can move right next to itself, and only it is left out';
END $$;

-- Only Edge Functions (after checking who is moving) may leave a booking out.
DO $$
BEGIN
  IF has_function_privilege('anon', 'public.get_available_slots_moving(text, uuid, date, uuid)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.get_available_slots_moving(text, uuid, date, uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'FAIL anyone can leave a booking out of the free times';
  END IF;
  IF NOT has_function_privilege('anon', 'public.get_available_slots(text, uuid, date)', 'EXECUTE') THEN
    RAISE EXCEPTION 'FAIL the Book page lost its free times';
  END IF;
  RAISE NOTICE 'ok  leaving a booking out is for Edge Functions only';
END $$;
