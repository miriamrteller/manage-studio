-- OpalSwift HQ: end the repeat-charge test, so nothing is ever charged again. Run the morning
-- after the monthly run, whatever its answer. Cancels the test plan (and any retry) and closes the
-- class to new sign-ups. The repeat ₪1 charge is refunded with Refund on that payment in HQ;
-- the first ₪1 stays (owner wants to see it reach the bank).
--
-- Expected: UPDATE 0 or 1 (billing_schedules; 0 if the charge already completed the plan),
-- UPDATE 1 (offerings), DO.

UPDATE billing_schedules s
   SET status = 'cancelled', next_attempt_at = NULL, updated_at = now()
  FROM engagements e
 WHERE e.id = s.engagement_id
   AND e.offering_id = '57875002-10f4-4375-9936-2f6ec97c09ae'
   AND s.status IN ('active', 'paused', 'suspended');

UPDATE offerings
   SET status = 'cancelled', online_booking = false, updated_at = now()
 WHERE id = '57875002-10f4-4375-9936-2f6ec97c09ae';

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM billing_schedules s JOIN engagements e ON e.id = s.engagement_id
     WHERE e.offering_id = '57875002-10f4-4375-9936-2f6ec97c09ae'
       AND s.status IN ('active', 'paused', 'suspended')
  ) THEN RAISE EXCEPTION 'a test plan can still charge'; END IF;
END $$;
