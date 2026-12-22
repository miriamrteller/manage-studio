-- Creative Ballet (creativeballet), owner decision 21 Dec 2026 (thread "Make OpalSwift prices
-- consistent"): the founding-family student on ₪190 a month pays ₪940 for the whole term up
-- front, not the worked-out ₪900 (owner: "she should somehow be getting 940 upfront").
--
-- Sets her enrolment's own up-front price to ₪940 (engagement b5514ff5…, class Kita 3-5). The
-- own price a month stays ₪190 and its note stays "Founding price"; the saved term price becomes
-- ₪190 a month / ₪940 up front. She has made no payments, so nothing paid changes.
-- Needs the code release with migration 20261221123000_own_upfront_price.
-- No personal data.
--
-- Expected: DO, returned 1 row (set_engagement_own_price), DO (check).

DO $$
DECLARE n int;
BEGIN
  SELECT count(*) INTO n FROM engagements e JOIN tenants t ON t.id = e.tenant_id
   WHERE e.id = 'b5514ff5-b292-4eb2-a4e5-b1781b3bf026'
     AND t.subdomain = 'creativeballet'
     AND e.status IN ('pending_payment', 'pending_waiver', 'active')
     AND e.own_monthly_minor = 19000
     AND e.own_upfront_minor IS NULL;
  IF n <> 1 THEN RAISE EXCEPTION 'expected the enrolment open at ₪190 a month with no own up-front price, found %', n; END IF;
END $$;

SELECT private.set_engagement_own_price(
  'b5514ff5-b292-4eb2-a4e5-b1781b3bf026', 19000,
  (SELECT own_price_note FROM engagements WHERE id = 'b5514ff5-b292-4eb2-a4e5-b1781b3bf026'),
  94000
);

DO $$
DECLARE n int;
BEGIN
  SELECT count(*) INTO n FROM engagements
   WHERE id = 'b5514ff5-b292-4eb2-a4e5-b1781b3bf026'
     AND own_monthly_minor = 19000
     AND own_upfront_minor = 94000
     AND (term_price IS NULL OR ((term_price->>'monthlyMinor')::int = 19000 AND (term_price->>'upfrontMinor')::int = 94000));
  IF n <> 1 THEN RAISE EXCEPTION 'own up-front price not set as expected'; END IF;
END $$;
