-- Deposit at booking: the balance a booking made follows the booking.
-- Fixture: client-portal seed. Studio "photo" (a…01), package "Wedding" (e…01, appointment).
-- Engagement A (f…0a) has job_details (a project); a plain booking (f…0c) is added here.
SET client_min_messages = notice;

-- 1. The new switch is off by default: packages keep taking the full price.
DO $$
BEGIN
  IF (SELECT booking_deposit FROM offerings WHERE id = 'e0000000-0000-4000-8000-000000000001') THEN
    RAISE EXCEPTION 'FAIL booking_deposit should default to off';
  END IF;
  RAISE NOTICE 'ok  packages take the full price until the studio changes them';
END $$;

-- A plain booking (no job_details) with its balance, as finalise-payment makes it.
INSERT INTO engagements (id, tenant_id, person_id, offering_id, status, booked_starts_at, booked_ends_at)
VALUES ('f0000000-0000-4000-8000-00000000000c', 'a0000000-0000-4000-8000-000000000001',
        'c0000000-0000-4000-8000-00000000000a', 'e0000000-0000-4000-8000-000000000001', 'active',
        '2027-03-10 08:00+00', '2027-03-10 10:00+00');
INSERT INTO job_payment_requests (tenant_id, engagement_id, label, amount_minor, due_date)
VALUES ('a0000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-00000000000c', 'Balance: Wedding', 70000, '2027-03-10');
-- A request the studio made by hand on the same booking (created_by set) is left alone.
INSERT INTO job_payment_requests (tenant_id, engagement_id, label, amount_minor, due_date, created_by)
VALUES ('a0000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-00000000000c', 'Extra', 5000, '2027-03-01',
        'b0000000-0000-4000-8000-00000000000e');

-- 2. Moving the booking moves the balance's due date (the studio's day) and resets reminders.
DO $$
DECLARE r job_payment_requests%ROWTYPE;
BEGIN
  UPDATE job_payment_requests SET due_reminder_sent_at = now()
   WHERE engagement_id = 'f0000000-0000-4000-8000-00000000000c' AND created_by IS NULL;
  -- 22:30 UTC on 14 April is already 15 April in Israel.
  UPDATE engagements SET booked_starts_at = '2027-04-14 22:30+00', booked_ends_at = '2027-04-15 00:30+00'
   WHERE id = 'f0000000-0000-4000-8000-00000000000c';
  SELECT * INTO r FROM job_payment_requests
   WHERE engagement_id = 'f0000000-0000-4000-8000-00000000000c' AND created_by IS NULL;
  IF r.due_date <> DATE '2027-04-15' OR r.due_reminder_sent_at IS NOT NULL THEN
    RAISE EXCEPTION 'FAIL moved booking: due % reminder %', r.due_date, r.due_reminder_sent_at;
  END IF;
  IF (SELECT due_date FROM job_payment_requests WHERE label = 'Extra') <> DATE '2027-03-01' THEN
    RAISE EXCEPTION 'FAIL a request the studio made changed';
  END IF;
  RAISE NOTICE 'ok  a moved booking moves its balance to the new day';
END $$;

-- 2b. A due date the studio set by hand stays when the booking moves (28 Dec 2026).
DO $$
DECLARE v_due DATE;
BEGIN
  UPDATE job_payment_requests SET due_date = '2027-04-01'
   WHERE engagement_id = 'f0000000-0000-4000-8000-00000000000c' AND created_by IS NULL;
  UPDATE engagements SET booked_starts_at = '2027-05-20 08:00+00', booked_ends_at = '2027-05-20 10:00+00'
   WHERE id = 'f0000000-0000-4000-8000-00000000000c';
  SELECT due_date INTO v_due FROM job_payment_requests
   WHERE engagement_id = 'f0000000-0000-4000-8000-00000000000c' AND created_by IS NULL;
  IF v_due <> DATE '2027-04-01' THEN
    RAISE EXCEPTION 'FAIL a due date set by hand was overwritten: %', v_due;
  END IF;
  RAISE NOTICE 'ok  a due date set by hand stays when the booking moves';
END $$;

-- 3. A project keeps its quote's deposit and balance when its date moves or it is cancelled.
DO $$
DECLARE v_due DATE;
BEGIN
  UPDATE job_payment_requests SET due_date = '2027-01-01' WHERE engagement_id = 'f0000000-0000-4000-8000-00000000000a';
  UPDATE engagements SET booked_starts_at = booked_starts_at + interval '5 days',
                         booked_ends_at = booked_ends_at + interval '5 days'
   WHERE id = 'f0000000-0000-4000-8000-00000000000a';
  UPDATE engagements SET status = 'cancelled' WHERE id = 'f0000000-0000-4000-8000-00000000000a';
  SELECT due_date INTO v_due FROM job_payment_requests WHERE engagement_id = 'f0000000-0000-4000-8000-00000000000a';
  IF v_due <> DATE '2027-01-01' OR EXISTS (
    SELECT 1 FROM job_payment_requests WHERE engagement_id = 'f0000000-0000-4000-8000-00000000000a' AND status = 'cancelled'
  ) THEN
    RAISE EXCEPTION 'FAIL a project''s quote requests changed';
  END IF;
  RAISE NOTICE 'ok  projects keep their quote''s deposit and balance';
END $$;

-- 4. Cancelling the booking cancels its unpaid balance; a paid one stays paid.
DO $$
BEGIN
  UPDATE engagements SET status = 'cancelled' WHERE id = 'f0000000-0000-4000-8000-00000000000c';
  IF (SELECT status FROM job_payment_requests
       WHERE engagement_id = 'f0000000-0000-4000-8000-00000000000c' AND created_by IS NULL) <> 'cancelled' THEN
    RAISE EXCEPTION 'FAIL cancelled booking kept its balance';
  END IF;
  IF (SELECT status FROM job_payment_requests WHERE label = 'Extra') <> 'pending' THEN
    RAISE EXCEPTION 'FAIL a request the studio made was cancelled';
  END IF;
  RAISE NOTICE 'ok  a cancelled booking cancels its unpaid balance';
END $$;
