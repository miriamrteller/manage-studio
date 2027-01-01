-- A late payment takes its booking back under the studio's lock (bug, 1 Jan 2027):
-- take_back_released_booking, and one hold makes one booking.
-- Fixture: 30_, 40_ and 41_ already run (studio "photo", its package bookable, 10:00 to 12:00).
-- A take-back and a new hold at the same moment: run.sh.
SET client_min_messages = notice;

DO $$
DECLARE
  v_studio UUID := 'a0000000-0000-4000-8000-000000000001';
  v_pkg    UUID := 'e0000000-0000-4000-8000-000000000001';
  v_day    DATE := (now() AT TIME ZONE 'Asia/Jerusalem')::date + 18;
  v_person UUID;
  v_late   UUID;
  v_other  UUID;
  v_hold   UUID;
  v_result TEXT;
  s        TIMESTAMPTZ := (v_day + time '10:00') AT TIME ZONE 'Asia/Jerusalem';
BEGIN
  INSERT INTO people (tenant_id, name, email) VALUES (v_studio, 'Late', 'late@x.test') RETURNING id INTO v_person;
  INSERT INTO engagements (tenant_id, person_id, offering_id, status, cancellation_reason, cancelled_at,
    booked_starts_at, booked_ends_at)
  VALUES (v_studio, v_person, v_pkg, 'cancelled', 'unpaid_released', now(), s, s + interval '20 min')
  RETURNING id INTO v_late;

  -- Someone holds the time: it stays gone.
  INSERT INTO scheduling_holds (tenant_id, offering_id, starts_at, ends_at, expires_at, client_name, client_email)
  VALUES (v_studio, v_pkg, s + interval '10 min', s + interval '30 min', now() + interval '10 min', 'H', 'h@x.test')
  RETURNING id INTO v_hold;
  v_result := take_back_released_booking(v_studio, v_late);
  IF v_result <> 'taken' THEN RAISE EXCEPTION 'FAIL took back a time someone holds: %', v_result; END IF;
  -- An expired hold doesn't count.
  UPDATE scheduling_holds SET expires_at = now() - interval '1 min' WHERE id = v_hold;

  -- Someone else booked it: it stays gone.
  INSERT INTO engagements (tenant_id, person_id, offering_id, status, booked_starts_at, booked_ends_at)
  VALUES (v_studio, v_person, v_pkg, 'active', s + interval '15 min', s + interval '35 min') RETURNING id INTO v_other;
  v_result := take_back_released_booking(v_studio, v_late);
  IF v_result <> 'taken' OR (SELECT status FROM engagements WHERE id = v_late) <> 'cancelled' THEN
    RAISE EXCEPTION 'FAIL took back a time someone else booked: %', v_result;
  END IF;
  UPDATE engagements SET status = 'cancelled', cancellation_reason = 'client_cancelled' WHERE id = v_other;

  -- Another studio can't bring it back.
  v_result := take_back_released_booking(gen_random_uuid(), v_late);
  IF v_result <> 'not_released' THEN RAISE EXCEPTION 'FAIL another studio: %', v_result; END IF;

  -- Free: it comes back as pending payment.
  v_result := take_back_released_booking(v_studio, v_late);
  IF v_result <> 'ok' OR (SELECT status FROM engagements WHERE id = v_late) <> 'pending_payment'
     OR (SELECT cancellation_reason FROM engagements WHERE id = v_late) IS NOT NULL THEN
    RAISE EXCEPTION 'FAIL a free time did not come back: %', v_result;
  END IF;
  -- A second call changes nothing.
  v_result := take_back_released_booking(v_studio, v_late);
  IF v_result <> 'not_released' THEN RAISE EXCEPTION 'FAIL a second call: %', v_result; END IF;

  -- Cancelled for another reason: never brought back.
  UPDATE engagements SET status = 'cancelled', cancellation_reason = 'client_cancelled' WHERE id = v_late;
  v_result := take_back_released_booking(v_studio, v_late);
  IF v_result <> 'not_released' THEN RAISE EXCEPTION 'FAIL brought back a cancelled booking: %', v_result; END IF;

  -- A time that has passed: never brought back.
  UPDATE engagements SET cancellation_reason = 'unpaid_released',
    booked_starts_at = now() - interval '1 hour', booked_ends_at = now() - interval '40 min' WHERE id = v_late;
  v_result := take_back_released_booking(v_studio, v_late);
  IF v_result <> 'past' THEN RAISE EXCEPTION 'FAIL brought back a past time: %', v_result; END IF;
  DELETE FROM engagements WHERE id IN (v_late, v_other);

  -- One hold makes one booking.
  INSERT INTO engagements (tenant_id, person_id, offering_id, status, booked_starts_at, booked_ends_at, scheduling_hold_id)
  VALUES (v_studio, v_person, v_pkg, 'pending_payment', s, s + interval '20 min', v_hold) RETURNING id INTO v_other;
  BEGIN
    INSERT INTO engagements (tenant_id, person_id, offering_id, status, booked_starts_at, booked_ends_at, scheduling_hold_id)
    VALUES (v_studio, v_person, v_pkg, 'pending_payment', s, s + interval '20 min', v_hold);
    RAISE EXCEPTION 'FAIL one hold made two bookings';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;
  DELETE FROM engagements WHERE id = v_other;
  DELETE FROM scheduling_holds WHERE id = v_hold;
  DELETE FROM people WHERE id = v_person;

  -- For Edge Functions only.
  IF has_function_privilege('anon', 'public.take_back_released_booking(uuid, uuid)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.take_back_released_booking(uuid, uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'FAIL take_back_released_booking is open to browsers';
  END IF;
  RAISE NOTICE 'ok  a late payment takes its booking back only when the time is free, once; one hold, one booking';
END $$;
