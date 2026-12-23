-- OpalSwift HQ: make the owner's ₪1-a-month test plan due today, so tonight's monthly run
-- (23:00 UTC) charges her saved card once with ChargeToken, through HQ's real Takbull keys.
-- Run after she enrolled in the class of 20261223150300 and paid the first ₪1 (that saved the card).
-- Paid = Takbull answered orderStatus 3; any other answer stays pending and is never re-sent.
-- last_period = this month, so after this one charge the plan is completed and nothing is
-- charged again. 20261223150320 then cancels it anyway.
--
-- Expected: DO, UPDATE 1 (billing_schedules), DO.
-- Guard: exactly one active plan on that class, with a saved Takbull card.

DO $$
DECLARE n int;
BEGIN
  SELECT count(*) INTO n FROM billing_schedules s
    JOIN engagements e ON e.id = s.engagement_id
   WHERE e.offering_id = '57875002-10f4-4375-9936-2f6ec97c09ae'
     AND s.status = 'active'
     AND EXISTS (SELECT 1 FROM payment_method_tokens p
                  WHERE p.billing_account_id = s.billing_account_id
                    AND p.provider = 'takbull' AND p.revoked_at IS NULL);
  IF n <> 1 THEN RAISE EXCEPTION 'expected one active test plan with a saved Takbull card, found %', n; END IF;
END $$;

UPDATE billing_schedules s
   SET next_billing_date = (now() AT TIME ZONE 'Asia/Jerusalem')::date,
       last_period = to_char(now() AT TIME ZONE 'Asia/Jerusalem', 'YYYY-MM'),
       next_attempt_at = NULL,
       attempt_count = 0,
       last_error = NULL,
       updated_at = now()
  FROM engagements e
 WHERE e.id = s.engagement_id
   AND e.offering_id = '57875002-10f4-4375-9936-2f6ec97c09ae'
   AND s.status = 'active';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM billing_schedules s JOIN engagements e ON e.id = s.engagement_id
     WHERE e.offering_id = '57875002-10f4-4375-9936-2f6ec97c09ae'
       AND s.status = 'active' AND s.next_billing_date = (now() AT TIME ZONE 'Asia/Jerusalem')::date
  ) THEN RAISE EXCEPTION 'test plan not made due today'; END IF;
END $$;
