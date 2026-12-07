-- OpalSwift HQ (subdomain hq) moves to Takbull for card payments and documents.
-- Owner request, 7 Dec 2026: HQ goes first, then Creative Ballet (which she moves herself).
-- Needs the release with Takbull PR 8 (#570), which shows the Takbull keys box in
-- Settings -> Payments for a Takbull studio. After this runs, the owner enters HQ's Takbull
-- API key and secret there and presses "Test connection".
--
-- Only HQ changes. The launch switch for new studios (takbull_launched) is NOT touched.
-- HQ has taken no payments, so switching is allowed. No personal data.
--
-- Expected: DO, UPDATE 1 (tenants).
-- Guard: refuses unless HQ is still on Grow with no payments taken.

DO $$
DECLARE n int;
BEGIN
  SELECT count(*) INTO n FROM tenants t
   WHERE t.subdomain = 'hq'
     AND t.payment_provider = 'grow' AND t.invoicing_provider = 'grow'
     AND NOT EXISTS (
       SELECT 1 FROM payments p
        WHERE p.tenant_id = t.id AND p.status IN ('succeeded', 'partially_refunded', 'refunded')
     );
  IF n <> 1 THEN RAISE EXCEPTION 'expected HQ on Grow with no payments taken, found %', n; END IF;
END $$;

UPDATE tenants
   SET payment_provider = 'takbull',
       invoicing_provider = 'takbull'
 WHERE subdomain = 'hq';
