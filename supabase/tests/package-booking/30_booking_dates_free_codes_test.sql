-- Booking dates, free codes, one-email codes and the words clients read (owner, 29 Dec 2026).
-- Fixture: client-portal seed, with 20_package_booking_test.sql already run (studio "photo").
SET client_min_messages = notice;

UPDATE offerings SET is_public = true, online_booking = true, price_display = 'show', status = 'active',
  price_minor = 4900, duration_mins = 20, deposit_percent = NULL
WHERE id = 'e0000000-0000-4000-8000-000000000001';

CREATE FUNCTION pg_temp.slots(p_days int) RETURNS int LANGUAGE sql AS $$
  SELECT count(*)::int FROM get_available_slots('photo', 'e0000000-0000-4000-8000-000000000001',
    (now() AT TIME ZONE 'Asia/Jerusalem')::date + p_days);
$$;

-- 1. Empty dates change nothing; a first and last day limit the times and the holds.
DO $$
DECLARE v_today DATE := (now() AT TIME ZONE 'Asia/Jerusalem')::date; r RECORD;
BEGIN
  IF pg_temp.slots(1) = 0 OR pg_temp.slots(6) = 0 THEN RAISE EXCEPTION 'FAIL empty dates limit something'; END IF;
  UPDATE tenant_scheduling_settings SET bookable_from = v_today + 2, bookable_until = v_today + 4
  WHERE tenant_id = 'a0000000-0000-4000-8000-000000000001';
  IF pg_temp.slots(1) <> 0 OR pg_temp.slots(5) <> 0 THEN RAISE EXCEPTION 'FAIL times outside the dates'; END IF;
  IF pg_temp.slots(2) = 0 OR pg_temp.slots(4) = 0 THEN RAISE EXCEPTION 'FAIL no times on the first or last day'; END IF;
  FOR r IN SELECT d FROM unnest(ARRAY[1, 5]) d LOOP
    BEGIN
      PERFORM create_scheduling_hold('photo', 'e0000000-0000-4000-8000-000000000001',
        (v_today + r.d + time '10:00') AT TIME ZONE 'Asia/Jerusalem', (v_today + r.d + time '10:20') AT TIME ZONE 'Asia/Jerusalem',
        'Test', 'test@x.test');
      RAISE EXCEPTION 'FAIL hold outside the dates';
    EXCEPTION WHEN OTHERS THEN
      IF SQLERRM NOT LIKE '%slot no longer available%' THEN RAISE; END IF;
    END;
  END LOOP;
  SELECT * INTO r FROM get_bookable_offerings_by_subdomain('photo') WHERE id = 'e0000000-0000-4000-8000-000000000001';
  IF r.bookable_from <> v_today + 2 OR r.bookable_until <> v_today + 4 OR r.booking_closed THEN
    RAISE EXCEPTION 'FAIL the public list does not carry the dates: %', r;
  END IF;
  RAISE NOTICE 'ok  a first and last day limit the times and the holds';
END $$;

-- 2. After the last day (or inside the notice before it), booking reads as closed.
DO $$
DECLARE v_today DATE := (now() AT TIME ZONE 'Asia/Jerusalem')::date; r RECORD;
BEGIN
  UPDATE tenant_scheduling_settings SET bookable_from = NULL, bookable_until = v_today - 1
  WHERE tenant_id = 'a0000000-0000-4000-8000-000000000001';
  SELECT * INTO r FROM get_bookable_offerings_by_subdomain('photo') WHERE id = 'e0000000-0000-4000-8000-000000000001';
  IF NOT r.booking_closed OR pg_temp.slots(0) <> 0 OR pg_temp.slots(3) <> 0 THEN RAISE EXCEPTION 'FAIL not closed after the last day'; END IF;
  UPDATE tenant_scheduling_settings SET bookable_until = v_today, advance_notice_hrs = 24
  WHERE tenant_id = 'a0000000-0000-4000-8000-000000000001';
  SELECT * INTO r FROM get_bookable_offerings_by_subdomain('photo') WHERE id = 'e0000000-0000-4000-8000-000000000001';
  IF NOT r.booking_closed THEN RAISE EXCEPTION 'FAIL last day is inside the notice but reads as open'; END IF;
  UPDATE tenant_scheduling_settings SET bookable_until = NULL, advance_notice_hrs = 0
  WHERE tenant_id = 'a0000000-0000-4000-8000-000000000001';
  SELECT * INTO r FROM get_bookable_offerings_by_subdomain('photo') WHERE id = 'e0000000-0000-4000-8000-000000000001';
  IF r.booking_closed IS DISTINCT FROM false THEN RAISE EXCEPTION 'FAIL no dates must read as open'; END IF;
  BEGIN
    UPDATE tenant_scheduling_settings SET bookable_from = v_today + 3, bookable_until = v_today + 2
    WHERE tenant_id = 'a0000000-0000-4000-8000-000000000001';
    RAISE EXCEPTION 'FAIL last day before the first day accepted';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  RAISE NOTICE 'ok  booking closes after the last day';
END $$;

-- 3. The public list says it is a video call, never where.
DO $$
DECLARE v JSONB;
BEGIN
  UPDATE offerings SET video_link = 'https://meet.example.test/abc',
    booking_texts = '{"name":{"en":"Set-up call","he":"שיחת הקמה"},"question":{"en":"What first?"},"answers":[{"en":"A class"}]}'
  WHERE id = 'e0000000-0000-4000-8000-000000000001';
  SELECT to_jsonb(g) INTO v FROM get_bookable_offerings_by_subdomain('photo') g WHERE g.id = 'e0000000-0000-4000-8000-000000000001';
  IF v->>'has_video_link' <> 'true' OR v::text LIKE '%meet.example%' THEN RAISE EXCEPTION 'FAIL video link on the public list: %', v; END IF;
  IF v->'booking_texts'->'answers'->0->>'en' <> 'A class' THEN RAISE EXCEPTION 'FAIL the question is not on the public list'; END IF;
  BEGIN
    UPDATE offerings SET video_link = 'javascript:alert(1)' WHERE id = 'e0000000-0000-4000-8000-000000000001';
    RAISE EXCEPTION 'FAIL a link that is not https accepted';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  RAISE NOTICE 'ok  the video link stays off the public list';
END $$;

-- 4. Codes: free, for one email, once, and only for a booking at a time.
DO $$
DECLARE
  v_studio UUID := 'a0000000-0000-4000-8000-000000000001';
  v_pkg UUID := 'e0000000-0000-4000-8000-000000000001';
  v_dana UUID; v_noa UUID; v_e1 UUID; v_e2 UUID; v_class UUID; v_class_eng UUID;
  v_at TIMESTAMPTZ := date_trunc('hour', now()) + interval '30 days'; r JSONB; v_row engagements%ROWTYPE;
BEGIN
  -- The lowest maximum discount a studio can set: "Free" is still free.
  INSERT INTO class_discount_settings (tenant_id, max_total_percent) VALUES (v_studio, 10)
  ON CONFLICT (tenant_id) DO UPDATE SET max_total_percent = 10;
  INSERT INTO people (tenant_id, name, email) VALUES (v_studio, 'Dana', 'dana@x.test') RETURNING id INTO v_dana;
  INSERT INTO people (tenant_id, name, email) VALUES (v_studio, 'Noa', 'noa@x.test') RETURNING id INTO v_noa;
  INSERT INTO engagements (tenant_id, person_id, offering_id, status, booked_starts_at, booked_ends_at)
  VALUES (v_studio, v_dana, v_pkg, 'pending_payment', v_at, v_at + interval '20 min') RETURNING id INTO v_e1;
  INSERT INTO engagements (tenant_id, person_id, offering_id, status, booked_starts_at, booked_ends_at)
  VALUES (v_studio, v_noa, v_pkg, 'pending_payment', v_at + interval '1 hour', v_at + interval '80 min') RETURNING id INTO v_e2;
  INSERT INTO class_discount_coupons (tenant_id, code, unit, value, max_uses, only_email)
  VALUES (v_studio, 'FREE-DANA', 'percent', 100, 1, 'dana@x.test');

  r := apply_class_coupon(v_e2, 'free-dana');
  IF r->>'reason' <> 'other_email' THEN RAISE EXCEPTION 'FAIL another email used the code: %', r; END IF;
  r := apply_class_coupon(v_e1, 'free-dana');
  IF r->>'ok' <> 'true' OR (r->>'amount_minor')::int <> 4900 THEN RAISE EXCEPTION 'FAIL the code is not free: %', r; END IF;
  SELECT * INTO v_row FROM engagements WHERE id = v_e1;
  IF v_row.first_discount_minor + v_row.discount_minor <> 4900 THEN RAISE EXCEPTION 'FAIL the booking is not free: %', v_row; END IF;

  -- Used once; free again when that booking is cancelled.
  UPDATE class_discount_coupons SET only_email = NULL WHERE code = 'FREE-DANA' AND tenant_id = v_studio;
  r := apply_class_coupon(v_e2, 'FREE-DANA');
  IF r->>'reason' <> 'used_up' THEN RAISE EXCEPTION 'FAIL used twice: %', r; END IF;
  UPDATE engagements SET status = 'cancelled' WHERE id = v_e1;
  r := apply_class_coupon(v_e2, 'FREE-DANA');
  IF r->>'ok' <> 'true' THEN RAISE EXCEPTION 'FAIL cancelling does not give the code back: %', r; END IF;

  -- They didn't come: the code stays used.
  UPDATE engagements SET status = 'cancelled', cancellation_reason = 'no_show' WHERE id = v_e2;
  IF private.coupon_uses((SELECT id FROM class_discount_coupons WHERE code = 'FREE-DANA' AND tenant_id = v_studio), NULL, NULL) <> 1 THEN
    RAISE EXCEPTION 'FAIL a missed booking gave its code back';
  END IF;
  UPDATE engagements SET status = 'pending_payment', cancellation_reason = NULL WHERE id = v_e2;

  -- Never a class, and never 95 percent.
  INSERT INTO offerings (tenant_id, name, offering_type, price_minor, start_time, end_time)
  VALUES (v_studio, 'Class', 'class', 10000, '16:00', '17:00') RETURNING id INTO v_class;
  INSERT INTO engagements (tenant_id, person_id, offering_id, status)
  VALUES (v_studio, v_noa, v_class, 'pending_payment') RETURNING id INTO v_class_eng;
  INSERT INTO class_discount_coupons (tenant_id, code, unit, value) VALUES (v_studio, 'FREE-ALL', 'percent', 100);
  r := apply_class_coupon(v_class_eng, 'FREE-ALL');
  IF r->>'reason' <> 'bookings_only' THEN RAISE EXCEPTION 'FAIL a free code made a class free: %', r; END IF;
  BEGIN
    INSERT INTO class_discount_coupons (tenant_id, code, unit, value) VALUES (v_studio, 'NINETYFIVE', 'percent', 95);
    RAISE EXCEPTION 'FAIL 95 percent accepted';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  -- An ordinary code still stops at the studio's maximum.
  INSERT INTO class_discount_coupons (tenant_id, code, unit, value) VALUES (v_studio, 'HALF', 'percent', 50);
  r := apply_class_coupon(v_e2, 'HALF');
  IF (r->>'amount_minor')::int <> 490 THEN RAISE EXCEPTION 'FAIL an ordinary code went over the maximum: %', r; END IF;
  RAISE NOTICE 'ok  free codes: one email, one use, bookings only';
END $$;

-- 5. The reminder carries the video link and the answer.
DO $$
DECLARE v_noa UUID; v_day TIMESTAMPTZ; r RECORD;
BEGIN
  SELECT id INTO v_noa FROM people WHERE email = 'noa@x.test';
  v_day := (((now() AT TIME ZONE 'Asia/Jerusalem')::date + 1) + time '12:00') AT TIME ZONE 'Asia/Jerusalem';
  INSERT INTO engagements (tenant_id, person_id, offering_id, status, booked_starts_at, booked_ends_at, booking_answer)
  VALUES ('a0000000-0000-4000-8000-000000000001', v_noa, 'e0000000-0000-4000-8000-000000000001', 'active', v_day, v_day + interval '20 min',
    '{"question":{"en":"What first?"},"answer":{"en":"A class"}}');
  SELECT * INTO r FROM list_due_appointment_reminders() WHERE person_id = v_noa;
  IF r.video_link IS DISTINCT FROM 'https://meet.example.test/abc' OR r.booking_answer->'answer'->>'en' <> 'A class' THEN
    RAISE EXCEPTION 'FAIL the reminder has no link or answer: %', r;
  END IF;
  RAISE NOTICE 'ok  the reminder carries the video link';
END $$;
