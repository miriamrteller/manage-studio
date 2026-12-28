-- Part of a payment due, recorded by the studio (owner, 22 Dec 2026).
-- Fixture: client-portal seed. Project A (f…0a) has "Deposit A" (₪1,000, pending).
SET client_min_messages = notice;

-- 1. ₪600 of ₪1,000: one payment of ₪600, the request paid for ₪600 (₪1,000 kept), a new
--    payment due of ₪400 for the rest, with the same label and due date.
DO $$
DECLARE
  v_req  job_payment_requests%ROWTYPE;
  v_rest job_payment_requests%ROWTYPE;
  v_res  JSONB;
BEGIN
  UPDATE job_payment_requests SET due_date = '2027-02-01' WHERE label = 'Deposit A';
  SELECT * INTO v_req FROM job_payment_requests WHERE label = 'Deposit A';
  v_res := record_job_request_part(v_req.id, 60000, 'cash', now(), 'part', NULL);
  IF NOT (v_res->>'ok')::BOOLEAN OR (v_res->>'rest_minor')::INT <> 40000 THEN
    RAISE EXCEPTION 'FAIL part not recorded: %', v_res;
  END IF;
  SELECT * INTO v_req FROM job_payment_requests WHERE id = v_req.id;
  IF v_req.status <> 'paid' OR v_req.amount_minor <> 60000 OR v_req.original_amount_minor <> 100000
     OR v_req.payment_id IS DISTINCT FROM (v_res->>'payment_id')::UUID THEN
    RAISE EXCEPTION 'FAIL request after part: % % % %', v_req.status, v_req.amount_minor, v_req.original_amount_minor, v_req.payment_id;
  END IF;
  IF (SELECT total_amount_minor FROM payments WHERE id = v_req.payment_id AND status = 'succeeded') <> 60000 THEN
    RAISE EXCEPTION 'FAIL the payment is not what was received';
  END IF;
  SELECT * INTO v_rest FROM job_payment_requests WHERE rest_of_request_id = v_req.id;
  IF v_rest.status <> 'pending' OR v_rest.amount_minor <> 40000 OR v_rest.label <> 'Deposit A'
     OR v_rest.due_date <> DATE '2027-02-01' OR v_rest.discount_lines <> '[]'::jsonb THEN
    RAISE EXCEPTION 'FAIL rest: % % % %', v_rest.status, v_rest.amount_minor, v_rest.label, v_rest.due_date;
  END IF;
  RAISE NOTICE 'ok  part of a payment due: paid for what came in, the rest stays owed';
END $$;

-- 2. Pressing Save twice: the second call changes nothing (no second payment, no second rest).
DO $$
DECLARE
  v_id  UUID := (SELECT id FROM job_payment_requests WHERE label = 'Deposit A' AND rest_of_request_id IS NULL);
  v_res JSONB;
BEGIN
  v_res := record_job_request_part(v_id, 60000, 'cash', now(), 'part', NULL);
  IF (v_res->>'ok')::BOOLEAN OR v_res->>'reason' <> 'not_collectable' THEN
    RAISE EXCEPTION 'FAIL second save was taken: %', v_res;
  END IF;
  IF (SELECT count(*) FROM job_payment_requests WHERE rest_of_request_id = v_id) <> 1
     OR (SELECT count(*) FROM payments WHERE job_payment_request_id = v_id) <> 1 THEN
    RAISE EXCEPTION 'FAIL second save made another rest or payment';
  END IF;
  RAISE NOTICE 'ok  saving twice records the part once';
END $$;

-- 3. All of it (or more) is not a part: nothing changes.
DO $$
DECLARE
  v_rest UUID := (SELECT id FROM job_payment_requests WHERE label = 'Deposit A' AND rest_of_request_id IS NOT NULL);
  v_res  JSONB;
BEGIN
  v_res := record_job_request_part(v_rest, 40000, 'cash', now(), 'all', NULL);
  IF (v_res->>'ok')::BOOLEAN OR v_res->>'reason' <> 'not_a_part' THEN
    RAISE EXCEPTION 'FAIL the whole amount was taken as a part: %', v_res;
  END IF;
  IF (SELECT status FROM job_payment_requests WHERE id = v_rest) <> 'pending' THEN
    RAISE EXCEPTION 'FAIL rest changed';
  END IF;
  RAISE NOTICE 'ok  all of it is not a part';
END $$;

-- 4. The rest can be paid in parts too, until nothing is left; the total stays ₪1,000.
DO $$
DECLARE
  v_rest UUID := (SELECT id FROM job_payment_requests WHERE label = 'Deposit A' AND rest_of_request_id IS NOT NULL);
  v_res  JSONB;
BEGIN
  v_res := record_job_request_part(v_rest, 15000, 'bank_transfer', now(), 'second part', NULL);
  IF NOT (v_res->>'ok')::BOOLEAN OR (v_res->>'rest_minor')::INT <> 25000 THEN
    RAISE EXCEPTION 'FAIL second part: %', v_res;
  END IF;
  IF (SELECT sum(amount_minor) FROM job_payment_requests
       WHERE engagement_id = 'f0000000-0000-4000-8000-00000000000a' AND label = 'Deposit A') <> 100000 THEN
    RAISE EXCEPTION 'FAIL the parts no longer add up to the deposit';
  END IF;
  IF (SELECT sum(amount_minor) FROM job_payment_requests
       WHERE engagement_id = 'f0000000-0000-4000-8000-00000000000a' AND label = 'Deposit A' AND status IN ('pending', 'sent')) <> 25000 THEN
    RAISE EXCEPTION 'FAIL what is owed is wrong';
  END IF;
  RAISE NOTICE 'ok  the rest can be paid in parts; paid + owed = the deposit';
END $$;

-- 5. Only the service role may call it.
DO $$
BEGIN
  IF has_function_privilege('authenticated', 'public.record_job_request_part(uuid, integer, text, timestamptz, text, uuid)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.record_job_request_part(uuid, integer, text, timestamptz, text, uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'FAIL clients can record part payments directly';
  END IF;
  RAISE NOTICE 'ok  only the service role records a part';
END $$;

-- 6. The rest of a balance that follows the project date keeps following it (27 Dec 2026).
DO $$
DECLARE
  v_eng  UUID := 'f0000000-0000-4000-8000-00000000000a';
  v_id   UUID;
  v_rest job_payment_requests%ROWTYPE;
  v_day  DATE := (now() AT TIME ZONE 'Asia/Jerusalem')::date + 12;
  v_res  JSONB;
BEGIN
  INSERT INTO job_payment_requests (tenant_id, engagement_id, label, amount_minor, currency, due_date, due_follows_project)
  SELECT tenant_id, v_engagement.id, 'Balance F', 50000, 'ILS', NULL, true
    FROM engagements v_engagement WHERE v_engagement.id = v_eng
  RETURNING id INTO v_id;
  v_res := record_job_request_part(v_id, 20000, 'cash', now(), 'part', NULL);
  IF NOT (v_res->>'ok')::BOOLEAN THEN RAISE EXCEPTION 'FAIL part: %', v_res; END IF;
  SELECT * INTO v_rest FROM job_payment_requests WHERE rest_of_request_id = v_id;
  IF NOT v_rest.due_follows_project THEN RAISE EXCEPTION 'FAIL the rest stopped following the project'; END IF;
  UPDATE engagements SET booked_starts_at = (v_day::timestamp AT TIME ZONE 'Asia/Jerusalem') + interval '10 hours'
   WHERE id = v_eng;
  IF (SELECT due_date FROM job_payment_requests WHERE id = v_rest.id) IS DISTINCT FROM v_day THEN
    RAISE EXCEPTION 'FAIL the rest did not take the project date';
  END IF;
  RAISE NOTICE 'ok  the rest of a balance keeps following the project date';
END $$;
