-- Own price a month (owner, 17 Dec 2026): ₪190 a month on a 5-month term with 5% off up front
-- gives ₪900 up front (₪950 less 5% = ₪902.50, rounded down to ₪5). The client's own % off
-- goes; taking the price off brings the term's figures back. Payments in parts add up per month.
CREATE TEMP TABLE ids AS SELECT
  gen_random_uuid() AS studio, gen_random_uuid() AS kid, gen_random_uuid() AS family,
  gen_random_uuid() AS season, gen_random_uuid() AS o1, gen_random_uuid() AS e1, gen_random_uuid() AS e2;

INSERT INTO tenants (id, name, subdomain, contact_email, payment_provider, invoicing_provider)
SELECT studio, 'Ballet', 'op-' || substr(md5(random()::text), 1, 8), 'b@example.test', 'grow', 'grow' FROM ids;
INSERT INTO people (id, tenant_id, name) SELECT kid, studio, 'Kid' FROM ids;
INSERT INTO seasons (id, tenant_id, name, start_date, end_date)
SELECT season, studio, 'Term', current_date, current_date + 120 FROM ids;
INSERT INTO offerings (id, tenant_id, season_id, name, offering_type, price_minor, billing_mode, billing_interval, start_time, end_time)
SELECT o1, studio, season, 'Kita 3-5', 'class', 22000, 'recurring', 'monthly', '16:00'::time, '17:00'::time FROM ids;
INSERT INTO tenant_term_pricing (tenant_id, upfront_discount_pct, round_minor) SELECT studio, 5, 500 FROM ids;

INSERT INTO engagements (id, tenant_id, person_id, offering_id, season_id, status, term_price)
SELECT e1, studio, kid, o1, season, 'pending_payment', jsonb_build_object(
  'plan', 'monthly', 'classCount', 16, 'perClassMinor', 5850, 'monthlyMinor', 18500, 'upfrontMinor', 88500,
  'upfrontPct', 5, 'trialCreditMinor', 0, 'months', jsonb_build_array('2026-12','2027-01','2027-02','2027-03','2027-04'),
  'firstPaymentMinor', jsonb_build_object('monthly', 18500, 'upfront', 88500))
FROM ids;

DO $$
DECLARE
  v ids%ROWTYPE;
  e engagements%ROWTYPE;
  b RECORD;
BEGIN
  SELECT * INTO v FROM ids;
  -- A client line, as a special price of ₪10 off would give.
  PERFORM set_config('opalswift.applying_class_coupon', 'on', true);
  UPDATE engagements SET discount_lines = '[{"kind":"client","amount_minor":1000}]' WHERE id = v.e1;
  PERFORM set_config('opalswift.applying_class_coupon', 'off', true);

  PERFORM private.set_engagement_own_price(v.e1, 19000, 'Founding price');
  SELECT * INTO e FROM engagements WHERE id = v.e1;
  IF e.own_monthly_minor <> 19000 OR (e.term_price->>'monthlyMinor')::int <> 19000
     OR (e.term_price->>'upfrontMinor')::int <> 90000
     OR (e.term_price->'firstPaymentMinor'->>'monthly')::int <> 19000
     OR (e.term_price->'firstPaymentMinor'->>'upfront')::int <> 90000 THEN
    RAISE EXCEPTION 'FAIL own price: %', e.term_price;
  END IF;
  IF e.discount_minor <> 0 OR jsonb_array_length(e.discount_lines) <> 0 THEN
    RAISE EXCEPTION 'FAIL client line kept: % %', e.discount_minor, e.discount_lines;
  END IF;

  -- A client line added later never stacks on the own price.
  PERFORM set_config('opalswift.applying_class_coupon', 'on', true);
  UPDATE engagements SET discount_lines = '[{"kind":"client","amount_minor":2200}]' WHERE id = v.e1;
  PERFORM set_config('opalswift.applying_class_coupon', 'off', true);
  SELECT * INTO e FROM engagements WHERE id = v.e1;
  IF e.discount_minor <> 0 THEN RAISE EXCEPTION 'FAIL client line stacked: %', e.discount_lines; END IF;

  -- Taking it off brings the term's own figures back.
  PERFORM private.set_engagement_own_price(v.e1, NULL, NULL);
  SELECT * INTO e FROM engagements WHERE id = v.e1;
  IF e.own_monthly_minor IS NOT NULL OR (e.term_price->>'monthlyMinor')::int <> 18500
     OR (e.term_price->>'upfrontMinor')::int <> 88500 OR e.term_price ? 'ownMonthlyMinor' THEN
    RAISE EXCEPTION 'FAIL own price off: %', e.term_price;
  END IF;

  -- The studio's own up-front price (owner, 21 Dec 2026: ₪190 a month, ₪940 up front).
  PERFORM private.set_engagement_own_price(v.e1, 19000, 'Founding price', 94000);
  SELECT * INTO e FROM engagements WHERE id = v.e1;
  IF e.own_upfront_minor <> 94000 OR (e.term_price->>'upfrontMinor')::int <> 94000
     OR (e.term_price->'firstPaymentMinor'->>'upfront')::int <> 94000
     OR (e.term_price->>'monthlyMinor')::int <> 19000 THEN
    RAISE EXCEPTION 'FAIL own up front: % %', e.own_upfront_minor, e.term_price;
  END IF;
  -- Left empty, it is worked out again; taking the own price off clears it.
  PERFORM private.set_engagement_own_price(v.e1, 19000, NULL);
  SELECT * INTO e FROM engagements WHERE id = v.e1;
  IF e.own_upfront_minor IS NOT NULL OR (e.term_price->>'upfrontMinor')::int <> 90000 THEN
    RAISE EXCEPTION 'FAIL own up front worked out: % %', e.own_upfront_minor, e.term_price;
  END IF;
  PERFORM private.set_engagement_own_price(v.e1, 19000, NULL, 94000);
  PERFORM private.set_engagement_own_price(v.e1, NULL, NULL);
  IF (SELECT own_upfront_minor FROM engagements WHERE id = v.e1) IS NOT NULL THEN
    RAISE EXCEPTION 'FAIL own up front kept after own price off';
  END IF;
  BEGIN
    PERFORM private.set_engagement_own_price(v.e1, 19000, NULL, 0);
    RAISE EXCEPTION 'FAIL zero up front accepted';
  EXCEPTION WHEN check_violation THEN NULL;
  END;

  -- Monthly plan follows the own price.
  PERFORM private.set_engagement_own_price(v.e1, 19000, NULL);
  UPDATE engagements SET status = 'active' WHERE id = v.e1;
  INSERT INTO billing_schedules (tenant_id, engagement_id, next_billing_date, amount_minor, status)
  SELECT studio, e1, '2027-01-01', 18500, 'active' FROM ids;
  PERFORM private.set_engagement_own_price(v.e1, 19500, NULL);
  IF (SELECT amount_minor FROM billing_schedules WHERE engagement_id = v.e1) <> 19500 THEN
    RAISE EXCEPTION 'FAIL schedule amount';
  END IF;

  -- Payments in parts: ₪100 then ₪50 of ₪190 for December leaves ₪40.
  INSERT INTO payments (tenant_id, engagement_id, person_id, charge_type, provider, total_amount_minor, currency, status, paid_at, paid_for_period, period_due_minor, pretax_amount_minor, vat_rate, vat_amount_minor)
  VALUES (v.studio, v.e1, v.kid, 'initial', 'manual', 10000, 'ILS', 'succeeded', now(), '2026-12', 19000, 0, 0, 0),
         (v.studio, v.e1, v.kid, 'renewal', 'manual', 5000, 'ILS', 'succeeded', now(), '2026-12', 19000, 0, 0, 0),
         (v.studio, v.e1, v.kid, 'renewal', 'manual', 19000, 'ILS', 'succeeded', now(), '2027-01', 19000, 0, 0, 0);
  SELECT * INTO b FROM enrolment_month_balances WHERE engagement_id = v.e1 AND period = '2026-12';
  IF b.due_minor <> 19000 OR b.paid_minor <> 15000 OR b.left_minor <> 4000 THEN
    RAISE EXCEPTION 'FAIL balance: % % %', b.due_minor, b.paid_minor, b.left_minor;
  END IF;
  SELECT * INTO b FROM enrolment_month_balances WHERE engagement_id = v.e1 AND period = '2027-01';
  IF b.left_minor <> 0 THEN RAISE EXCEPTION 'FAIL full month'; END IF;

  BEGIN
    PERFORM private.set_engagement_own_price(v.e1, 0, NULL);
    RAISE EXCEPTION 'FAIL zero accepted';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
END;
$$;

SELECT 'own price + part payments: all checks passed' AS result;
