-- OpalSwift HQ (subdomain hq): set up one ₪1 test class so the owner can make a real
-- Takbull card payment on live HQ (owner request, 23 Dec 2026: "set it all up and I'll pay").
-- The Takbull sandbox is down, so this is the first real check of card payments.
--
-- Only HQ changes:
--   1. Classes turned on (teaches_classes), as ticking Classes in Settings > Your business does.
--      Done directly because set_business_profile() needs a signed-in owner; the guard trigger
--      only stops the authenticated/anon roles.
--   2. One season "Test" and one one-off class "Test" at ₪1 (100 agorot), fixed ids so the
--      enrol link is known: /enrol?class=888fa476-53ec-455a-8bfd-85fd39d0807a&term=9ea6f1ba-6097-44f3-a20c-2d4ee2871289
-- Nobody enrols or pays here. The owner pays herself, and deletes the class afterwards.
-- No personal data.
--
-- Expected: DO, UPDATE 1 (tenants), INSERT 0 1 (seasons), INSERT 0 1 (offerings), DO.
-- Guard: refuses unless HQ is on Takbull with no classes yet.

DO $$
DECLARE n int;
BEGIN
  SELECT count(*) INTO n FROM tenants t
   WHERE t.subdomain = 'hq'
     AND t.payment_provider = 'takbull'
     AND NOT EXISTS (SELECT 1 FROM offerings o WHERE o.tenant_id = t.id AND o.offering_type = 'class');
  IF n <> 1 THEN RAISE EXCEPTION 'expected HQ on Takbull with no classes, found %', n; END IF;
END $$;

UPDATE tenants
   SET teaches_classes = true,
       updated_at = now()
 WHERE subdomain = 'hq';

INSERT INTO seasons (id, tenant_id, name, start_date, end_date, status)
SELECT '9ea6f1ba-6097-44f3-a20c-2d4ee2871289'::uuid, t.id, 'Test', DATE '2026-12-23', DATE '2027-06-30', 'active'
  FROM tenants t WHERE t.subdomain = 'hq';

INSERT INTO offerings (
  id, tenant_id, season_id, name, offering_type, day_of_week, start_time, end_time,
  max_capacity, price_minor, currency, is_public, delivery_mode, billing_mode,
  renewal_policy, setup_fee_minor, waiver_required, status, online_booking, price_display
)
SELECT '888fa476-53ec-455a-8bfd-85fd39d0807a'::uuid, t.id, '9ea6f1ba-6097-44f3-a20c-2d4ee2871289'::uuid,
       'Test', 'class', 2, TIME '09:00', TIME '10:00',
       5, 100, 'ILS', true, 'scheduled', 'one_time',
       'none', 0, false, 'active', true, 'show'
  FROM tenants t WHERE t.subdomain = 'hq';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM offerings o JOIN tenants t ON t.id = o.tenant_id
     WHERE t.subdomain = 'hq' AND t.teaches_classes
       AND o.id = '888fa476-53ec-455a-8bfd-85fd39d0807a' AND o.price_minor = 100
       AND o.billing_mode = 'one_time'
  ) THEN RAISE EXCEPTION 'HQ test class not set up'; END IF;
END $$;
