-- Creative Ballet (creativeballet), owner decision 28 Nov 2026: back to the original monthly prices.
--   * Term of 17 classes, 5 monthly payments: ₪220 (45 min) / ₪260 (1 hour) a month,
--     so ₪65 / ₪76.50 a class (17 × 65 = 1,105 → ₪220 a month; 17 × 76.50 = 1,300.50 → ₪260).
--   * Founding Families 10% this term: ₪58.50 / ₪68.85 a class, ending with this term (14 Apr 2027).
--   * Lowest price per class after all discounts stays ₪50 / ₪60.
--   * Class cards (high school + women): 1 class ₪90, 5 classes ₪425, 10 classes ₪800
--     (monthly must stay cheaper per class than any card).
-- Includes everything 20261125152500_creativeballet_founding_10pct_floor did (that file never ran;
-- after this one its own guard refuses it, so it can't overwrite these prices).
-- Expected: UPDATE 2 (45-min classes), UPDATE 3 (1-hour classes), UPDATE 1 (studio rules),
--           UPDATE 1, UPDATE 1, UPDATE 1 (class cards).
-- Guard: refuses unless the 5 classes and 3 cards are still at their 24 Nov prices.

DO $$
DECLARE
  tid uuid;
  n int;
BEGIN
  SELECT id INTO tid FROM tenants WHERE subdomain = 'creativeballet';
  IF tid IS NULL THEN RAISE EXCEPTION 'creativeballet not found'; END IF;
  SELECT count(*) INTO n FROM offerings WHERE tenant_id = tid AND price_per_class_minor IN (6000, 7000);
  IF n <> 5 THEN RAISE EXCEPTION 'expected 5 term-priced classes at 60/70, found %', n; END IF;
  SELECT count(*) INTO n FROM class_card_types
   WHERE tenant_id = tid AND (class_count, price_minor) IN ((1, 8500), (5, 40000), (10, 75000));
  IF n <> 3 THEN RAISE EXCEPTION 'expected 3 class cards at 85/400/750, found %', n; END IF;
  SELECT count(*) INTO n FROM tenant_term_pricing WHERE tenant_id = tid;
  IF n <> 1 THEN RAISE EXCEPTION 'expected 1 term pricing row, found %', n; END IF;
END $$;

-- 45 minutes (Kita 1-2, Kita 3-5)
UPDATE offerings
   SET price_per_class_minor = 6500, early_price_per_class_minor = 5850,
       min_price_per_class_minor = 5000, price_minor = 22000
 WHERE id IN ('fd02732d-5c0b-4f65-ae12-de1b77a94992', '03f502eb-b128-4e99-89d5-3a7d3c05c290')
   AND price_per_class_minor = 6000;

-- 1 hour (Kita 6+, High School, Womens)
UPDATE offerings
   SET price_per_class_minor = 7650, early_price_per_class_minor = 6885,
       min_price_per_class_minor = 6000, price_minor = 26000
 WHERE id IN ('11bbd279-f678-4f99-a3d8-3c7b1b688a2f', '80a00931-7346-4b2e-9e3b-006ca319a77a', '265d47cb-f668-4fbf-9598-bcfea67c6795')
   AND price_per_class_minor = 7000;

-- Founding price for this term only.
UPDATE tenant_term_pricing
   SET early_until = '2027-04-14'
 WHERE tenant_id = (SELECT id FROM tenants WHERE subdomain = 'creativeballet');

-- Class cards
UPDATE class_card_types SET price_minor = 9000
 WHERE id = 'd17661b7-cf95-43c1-b8ae-2f69dec035c2' AND class_count = 1 AND price_minor = 8500;
UPDATE class_card_types SET price_minor = 42500
 WHERE id = '4dcf4bb1-c8c2-4f27-972c-a7637234f620' AND class_count = 5 AND price_minor = 40000;
UPDATE class_card_types SET price_minor = 80000
 WHERE id = '78d2f9be-2dad-4307-94a9-2cf8c1711f2b' AND class_count = 10 AND price_minor = 75000;
