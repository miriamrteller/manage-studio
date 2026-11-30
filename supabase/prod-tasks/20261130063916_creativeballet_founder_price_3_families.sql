-- Creative Ballet (creativeballet), owner decision 30 Nov 2026: the three families who signed up
-- before enrolment opened keep the founding price they were shown (₪190 for 45 min / ₪225 for
-- 1 hour a month). With today's founding 10% the monthly payment is ₪200 / ₪235, so each gets a
-- client discount of ₪10 off every payment, matched on the email they signed up with (taken
-- from their sign-up by id, so no personal data in this file). Applied automatically when they
-- enrol. Existing rows for these emails are left as they are.
--
-- Expected: INSERT 0 3. Guard: refuses unless exactly these 3 sign-ups exist with an email.

DO $$
DECLARE n int;
BEGIN
  SELECT count(*) INTO n FROM leads l JOIN tenants t ON t.id = l.tenant_id
   WHERE t.subdomain = 'creativeballet'
     AND l.id IN ('de7d4a76-c447-4f1c-836c-b32c7e539059',
                  'd5f005a2-b69c-4118-9bdd-47b827e46466',
                  '71628296-8fbb-4d92-8bba-3acc95e43420')
     AND position('@' IN coalesce(l.email, '')) > 1;
  IF n <> 3 THEN RAISE EXCEPTION 'expected 3 founder sign-ups with an email, found %', n; END IF;
END $$;

INSERT INTO class_discount_clients (tenant_id, email, unit, value, note)
SELECT l.tenant_id, lower(btrim(l.email)), 'amount', 1000,
       'Founding family (signed up before enrolment): ₪190 / ₪225 a month, first year'
  FROM leads l JOIN tenants t ON t.id = l.tenant_id
 WHERE t.subdomain = 'creativeballet'
   AND l.id IN ('de7d4a76-c447-4f1c-836c-b32c7e539059',
                'd5f005a2-b69c-4118-9bdd-47b827e46466',
                '71628296-8fbb-4d92-8bba-3acc95e43420')
ON CONFLICT (tenant_id, email) DO NOTHING;
