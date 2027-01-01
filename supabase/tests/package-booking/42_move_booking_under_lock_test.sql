-- Moving a booking checks and saves under the studio's lock (bug, 1 Jan 2027): move_booking.
-- Fixture: 30_, 40_ and 41_ already run (studio "photo", its package bookable, no notice, no
-- dates, 10:00 to 12:00 every day, 20-minute package). Two moves at once: run.sh.
SET client_min_messages = notice;

DO $$
DECLARE
  v_studio UUID := 'a0000000-0000-4000-8000-000000000001';
  v_pkg    UUID := 'e0000000-0000-4000-8000-000000000001';
  v_day    DATE := (now() AT TIME ZONE 'Asia/Jerusalem')::date + 16;
  v_person UUID;
  v_mine   UUID;
  v_other  UUID;
  v_result TEXT;
  at       TIMESTAMPTZ;
BEGIN
  UPDATE offerings SET duration_mins = 15 WHERE id = v_pkg;
  UPDATE tenant_scheduling_settings SET buffer_mins = 0, max_per_day = NULL, keep_next_free = false
  WHERE tenant_id = v_studio;

  INSERT INTO people (tenant_id, name, email) VALUES (v_studio, 'Lock', 'lock@x.test') RETURNING id INTO v_person;
  INSERT INTO engagements (tenant_id, person_id, offering_id, status, booked_starts_at, booked_ends_at)
  VALUES (v_studio, v_person, v_pkg, 'active',
    (v_day + time '10:00') AT TIME ZONE 'Asia/Jerusalem', (v_day + time '10:15') AT TIME ZONE 'Asia/Jerusalem')
  RETURNING id INTO v_mine;
  INSERT INTO engagements (tenant_id, person_id, offering_id, status, booked_starts_at, booked_ends_at)
  VALUES (v_studio, v_person, v_pkg, 'active',
    (v_day + time '11:00') AT TIME ZONE 'Asia/Jerusalem', (v_day + time '11:15') AT TIME ZONE 'Asia/Jerusalem')
  RETURNING id INTO v_other;

  -- Onto another booking: refused, for the studio too.
  at := (v_day + time '11:00') AT TIME ZONE 'Asia/Jerusalem';
  v_result := move_booking(v_studio, v_mine, (v_day + time '10:00') AT TIME ZONE 'Asia/Jerusalem', at, at + interval '15 min', false);
  IF v_result <> 'taken' THEN RAISE EXCEPTION 'FAIL moved onto another booking: %', v_result; END IF;

  -- Onto someone's live hold: refused. An expired one doesn't count.
  INSERT INTO scheduling_holds (tenant_id, offering_id, starts_at, ends_at, expires_at, client_name, client_email)
  VALUES (v_studio, v_pkg, (v_day + time '10:30') AT TIME ZONE 'Asia/Jerusalem',
    (v_day + time '10:45') AT TIME ZONE 'Asia/Jerusalem', now() + interval '10 min', 'H', 'h@x.test');
  at := (v_day + time '10:30') AT TIME ZONE 'Asia/Jerusalem';
  v_result := move_booking(v_studio, v_mine, (v_day + time '10:00') AT TIME ZONE 'Asia/Jerusalem', at, at + interval '15 min', false);
  IF v_result <> 'taken' THEN RAISE EXCEPTION 'FAIL moved onto a live hold: %', v_result; END IF;
  UPDATE scheduling_holds SET expires_at = now() - interval '1 min' WHERE tenant_id = v_studio AND client_email = 'h@x.test';

  -- With the times next to a booking kept free, a client can't move next to another booking.
  UPDATE tenant_scheduling_settings SET keep_next_free = true WHERE tenant_id = v_studio;
  at := (v_day + time '11:15') AT TIME ZONE 'Asia/Jerusalem';
  v_result := move_booking(v_studio, v_mine, (v_day + time '10:00') AT TIME ZONE 'Asia/Jerusalem', at, at + interval '15 min', true);
  IF v_result <> 'taken' THEN RAISE EXCEPTION 'FAIL a client moved next to a booking with the times next to it kept free: %', v_result; END IF;
  -- ... but next to itself is fine (its own time is left out).
  at := (v_day + time '10:15') AT TIME ZONE 'Asia/Jerusalem';
  v_result := move_booking(v_studio, v_mine, (v_day + time '10:00') AT TIME ZONE 'Asia/Jerusalem', at, at + interval '15 min', true);
  IF v_result <> 'ok' THEN RAISE EXCEPTION 'FAIL could not move next to itself: %', v_result; END IF;
  IF (SELECT booked_starts_at FROM engagements WHERE id = v_mine) <> at
     OR (SELECT booked_ends_at FROM engagements WHERE id = v_mine) <> at + interval '15 min' THEN
    RAISE EXCEPTION 'FAIL the move was not saved';
  END IF;

  -- A second press with the old time: the booking has moved, so nothing changes.
  v_result := move_booking(v_studio, v_mine, (v_day + time '10:00') AT TIME ZONE 'Asia/Jerusalem',
    (v_day + time '10:30') AT TIME ZONE 'Asia/Jerusalem', (v_day + time '10:45') AT TIME ZONE 'Asia/Jerusalem', false);
  IF v_result <> 'not_changeable' OR (SELECT booked_starts_at FROM engagements WHERE id = v_mine) <> at THEN
    RAISE EXCEPTION 'FAIL a second press moved the booking again: %', v_result;
  END IF;

  -- The studio itself still can, as before (checked here, then moved back): the tick limits clients.
  v_result := move_booking(v_studio, v_mine, at, (v_day + time '11:15') AT TIME ZONE 'Asia/Jerusalem',
    (v_day + time '11:30') AT TIME ZONE 'Asia/Jerusalem', false);
  IF v_result <> 'ok' THEN RAISE EXCEPTION 'FAIL the studio could not move a booking next to another one: %', v_result; END IF;
  -- ... but never onto it.
  v_result := move_booking(v_studio, v_mine, (v_day + time '11:15') AT TIME ZONE 'Asia/Jerusalem',
    (v_day + time '11:05') AT TIME ZONE 'Asia/Jerusalem', (v_day + time '11:20') AT TIME ZONE 'Asia/Jerusalem', false);
  IF v_result <> 'taken' THEN RAISE EXCEPTION 'FAIL the studio moved onto another booking: %', v_result; END IF;
  v_result := move_booking(v_studio, v_mine, (v_day + time '11:15') AT TIME ZONE 'Asia/Jerusalem', at, at + interval '15 min', false);
  IF v_result <> 'ok' THEN RAISE EXCEPTION 'FAIL moving back: %', v_result; END IF;

  -- A client may only take a time the booking page offers (10:20 is between appointments).
  UPDATE tenant_scheduling_settings SET keep_next_free = false WHERE tenant_id = v_studio;
  at := (v_day + time '10:20') AT TIME ZONE 'Asia/Jerusalem';
  v_result := move_booking(v_studio, v_mine, (v_day + time '10:15') AT TIME ZONE 'Asia/Jerusalem', at, at + interval '15 min', true);
  IF v_result <> 'taken' THEN RAISE EXCEPTION 'FAIL a client took a time the page never offers: %', v_result; END IF;

  -- A cancelled booking, or one in another studio, can't be moved.
  UPDATE engagements SET status = 'cancelled' WHERE id = v_other;
  v_result := move_booking(v_studio, v_other, (v_day + time '11:00') AT TIME ZONE 'Asia/Jerusalem',
    (v_day + time '11:30') AT TIME ZONE 'Asia/Jerusalem', (v_day + time '11:45') AT TIME ZONE 'Asia/Jerusalem', false);
  IF v_result <> 'not_changeable' THEN RAISE EXCEPTION 'FAIL moved a cancelled booking: %', v_result; END IF;
  v_result := move_booking(gen_random_uuid(), v_mine, (v_day + time '10:15') AT TIME ZONE 'Asia/Jerusalem',
    (v_day + time '11:30') AT TIME ZONE 'Asia/Jerusalem', (v_day + time '11:45') AT TIME ZONE 'Asia/Jerusalem', false);
  IF v_result <> 'not_changeable' THEN RAISE EXCEPTION 'FAIL moved another studio''s booking: %', v_result; END IF;

  DELETE FROM scheduling_holds WHERE tenant_id = v_studio AND client_email = 'h@x.test';
  UPDATE engagements SET status = 'cancelled' WHERE person_id = v_person;
  UPDATE offerings SET duration_mins = 20 WHERE id = v_pkg;
  RAISE NOTICE 'ok  a move is checked and saved in one go: no clash, no second move, a client never next to a booking when kept free, the studio still can';
END $$;

-- Only Edge Functions (after checking who is moving) may move a booking this way.
DO $$
BEGIN
  IF has_function_privilege('anon', 'public.move_booking(uuid, uuid, timestamptz, timestamptz, timestamptz, boolean)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.move_booking(uuid, uuid, timestamptz, timestamptz, timestamptz, boolean)', 'EXECUTE') THEN
    RAISE EXCEPTION 'FAIL anyone can move a booking directly';
  END IF;
  RAISE NOTICE 'ok  moving a booking directly is for Edge Functions only';
END $$;
