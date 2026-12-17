-- Creative Ballet (creativeballet), owner decision 17 Dec 2026 (thread "Make OpalSwift prices
-- consistent"): one founding-family student keeps the first founding price, ₪190 a month, paid
-- monthly. Paying the whole term up front would be ₪190 x 5 months less 5% = ₪902.50, rounded
-- down to ₪900 (owner: "we always round, so 900").
--
-- Sets her enrolment's own price a month to ₪190 (engagement b5514ff5…, class Kita 3-5): the saved
-- term price becomes ₪190 a month / ₪900 up front, the ₪10 client line comes off, and the monthly
-- plan (if one exists by then) follows. Her family's 10% special price (class_discount_clients
-- 12d70a7f…) is removed, because the fixed price replaces it (never both).
-- Needs the code release with migration 20261217150500_own_price_and_part_payments.
-- No personal data.
--
-- Expected: DO, returned 1 row (set_engagement_own_price), DELETE 1, DO (check).

DO $$
DECLARE n int;
BEGIN
  SELECT count(*) INTO n FROM engagements e JOIN tenants t ON t.id = e.tenant_id
   WHERE e.id = 'b5514ff5-b292-4eb2-a4e5-b1781b3bf026'
     AND t.subdomain = 'creativeballet'
     AND e.status IN ('pending_payment', 'pending_waiver', 'active')
     AND e.own_monthly_minor IS NULL;
  IF n <> 1 THEN RAISE EXCEPTION 'expected the enrolment open, with no own price yet, found %', n; END IF;
END $$;

SELECT private.set_engagement_own_price('b5514ff5-b292-4eb2-a4e5-b1781b3bf026', 19000, 'Founding price');

DELETE FROM class_discount_clients c
 USING tenants t
 WHERE c.id = '12d70a7f-ef32-499d-8971-3fb2b14b5217'
   AND t.id = c.tenant_id
   AND t.subdomain = 'creativeballet';

DO $$
DECLARE n int;
BEGIN
  SELECT count(*) INTO n FROM engagements
   WHERE id = 'b5514ff5-b292-4eb2-a4e5-b1781b3bf026'
     AND own_monthly_minor = 19000
     AND (term_price IS NULL OR ((term_price->>'monthlyMinor')::int = 19000 AND (term_price->>'upfrontMinor')::int = 90000))
     AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(COALESCE(discount_lines, '[]'::jsonb)) l WHERE l->>'kind' = 'client');
  IF n <> 1 THEN RAISE EXCEPTION 'own price not set as expected'; END IF;
END $$;
