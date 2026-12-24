-- OpalSwift HQ (subdomain hq): close the ₪1 "Test" class set up by
-- 20261223140649_hq_takbull_test_class.sql, and turn Classes off again.
-- Owner, 24 Dec 2026: HQ sells only the subscription, no classes; the class was only for testing.
--
-- RUN ONLY once the payment tests that use the class are finished (first card payment,
-- receipt, saved card, and the refund test if it uses this class).
--
-- What changes (only HQ):
--   1. The "Test" class: cancelled and taken off the public list.
--   2. The "Test" season: completed.
--   3. Classes turned off (teaches_classes), as unticking Classes in Settings > Your business
--      does. Done directly because set_business_profile() needs a signed-in owner; the guard
--      trigger only stops the authenticated/anon roles.
-- Kept: every payment, document, enrolment and saved card. Nothing is deleted, no email is sent.
-- No personal data.
--
-- Expected: DO, UPDATE 1 (offerings), UPDATE 1 (seasons), UPDATE 1 (tenants), DO.
-- Classes may already be off (the owner unticked it on 24 Dec); the tenants UPDATE still counts 1.
-- The final check looks only at the test class: HQ's hidden pay-through offering (made by
-- "Ask for a payment") stays active on purpose.
-- Guard: refuses if the class is missing, or if a payment on it started in the last 30 minutes
-- is still waiting (pending), so it never closes the class in the middle of a payment.
-- An older pending row is an abandoned payment window and doesn't hold it up.

DO $$
DECLARE n int; waiting int;
BEGIN
  SELECT count(*) INTO n FROM offerings o JOIN tenants t ON t.id = o.tenant_id
   WHERE t.subdomain = 'hq' AND o.id = '888fa476-53ec-455a-8bfd-85fd39d0807a';
  IF n <> 1 THEN RAISE EXCEPTION 'expected the HQ test class, found %', n; END IF;

  SELECT count(*) INTO waiting FROM payments p
   WHERE p.offering_id = '888fa476-53ec-455a-8bfd-85fd39d0807a' AND p.status = 'pending'
     AND p.created_at > now() - interval '30 minutes';
  IF waiting > 0 THEN RAISE EXCEPTION 'a payment on the test class is still pending (%)', waiting; END IF;
END $$;

UPDATE offerings
   SET status = 'cancelled',
       is_public = false,
       updated_at = now()
 WHERE id = '888fa476-53ec-455a-8bfd-85fd39d0807a'
   AND tenant_id = (SELECT id FROM tenants WHERE subdomain = 'hq');

UPDATE seasons
   SET status = 'completed'
 WHERE id = '9ea6f1ba-6097-44f3-a20c-2d4ee2871289'
   AND tenant_id = (SELECT id FROM tenants WHERE subdomain = 'hq');

UPDATE tenants
   SET teaches_classes = false,
       updated_at = now()
 WHERE subdomain = 'hq';

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM offerings o JOIN tenants t ON t.id = o.tenant_id
     WHERE t.subdomain = 'hq' AND o.id = '888fa476-53ec-455a-8bfd-85fd39d0807a'
       AND (o.status <> 'cancelled' OR o.is_public OR t.teaches_classes)
  ) THEN RAISE EXCEPTION 'HQ test class not closed'; END IF;
END $$;
