-- OpalSwift HQ (subdomain hq): one ₪1-a-month test class for the real repeat-charge test
-- (coordinator for the owner, 23 Dec 2026). Run only after the ₪1 card test on HQ has passed and
-- the owner has said yes to this test. She enrols herself with this link and pays the first ₪1,
-- which saves her card:
--   /enrol?class=57875002-10f4-4375-9936-2f6ec97c09ae&term=9ea6f1ba-6097-44f3-a20c-2d4ee2871289
-- Nobody else can buy it: 1 place only (taken by her enrolment) and the link goes only to her.
-- Run this file right before she pays. Then 20261223150310 makes one month due, and
-- 20261223150320 stops it for good. Reuses the "Test" season of 20261223140649. No personal data.
--
-- Expected: DO, INSERT 0 1 (offerings), DO.
-- Guard: HQ on Takbull, the Test season there, and this class not made yet.

DO $$
DECLARE n int;
BEGIN
  SELECT count(*) INTO n FROM tenants t
    JOIN seasons s ON s.tenant_id = t.id AND s.id = '9ea6f1ba-6097-44f3-a20c-2d4ee2871289'
   WHERE t.subdomain = 'hq' AND t.payment_provider = 'takbull'
     AND NOT EXISTS (SELECT 1 FROM offerings o WHERE o.id = '57875002-10f4-4375-9936-2f6ec97c09ae');
  IF n <> 1 THEN RAISE EXCEPTION 'expected HQ on Takbull with the Test season and no repeat-charge class, found %', n; END IF;
END $$;

INSERT INTO offerings (
  id, tenant_id, season_id, name, offering_type, day_of_week, start_time, end_time,
  max_capacity, price_minor, currency, is_public, delivery_mode, billing_mode, billing_interval,
  renewal_policy, setup_fee_minor, waiver_required, status, online_booking, price_display
)
SELECT '57875002-10f4-4375-9936-2f6ec97c09ae'::uuid, t.id, '9ea6f1ba-6097-44f3-a20c-2d4ee2871289'::uuid,
       'Monthly test', 'class', 3, TIME '09:00', TIME '10:00',
       1, 100, 'ILS', true, 'scheduled', 'recurring', 'monthly',
       'none', 0, false, 'active', true, 'show'
  FROM tenants t WHERE t.subdomain = 'hq';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM offerings o JOIN tenants t ON t.id = o.tenant_id
     WHERE t.subdomain = 'hq' AND o.id = '57875002-10f4-4375-9936-2f6ec97c09ae'
       AND o.price_minor = 100 AND o.billing_mode = 'recurring' AND o.max_capacity = 1
  ) THEN RAISE EXCEPTION 'HQ repeat-charge class not set up'; END IF;
END $$;
