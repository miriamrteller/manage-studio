-- Refunds in every income total (bug, 31 Dec 2026): a full refund marks the payment 'refunded'
-- and adds a minus row that 'succeeded'. Totals that left out 'refunded' kept the minus but not
-- the payment, so ₪500 refunded in full counted as -₪500. Each total must agree with the
-- 12-month chart, which adds up every row where money moved.
CREATE TEMP TABLE ids AS SELECT gen_random_uuid() AS studio, gen_random_uuid() AS other_studio;
GRANT SELECT ON ids TO service_role;

INSERT INTO tenants (id, name, subdomain, contact_email, skin)
SELECT studio, 'Studio', 'ci-r-' || substr(md5(random()::text), 1, 8), 's@example.test', 'generic' FROM ids
UNION ALL
SELECT other_studio, 'Other', 'ci-ro-' || substr(md5(random()::text), 1, 8), 'o@example.test', 'generic' FROM ids;

INSERT INTO people (tenant_id, name) SELECT studio, 'Client' FROM ids UNION ALL SELECT other_studio, 'Client' FROM ids;

-- Times are noon in Israel, so each falls on the day named whatever the server's zone.
CREATE FUNCTION pg_temp.pay(p_tenant uuid, p_amount int, p_status text, p_at text, p_refunded int DEFAULT NULL,
                            p_refunds uuid DEFAULT NULL, p_type text DEFAULT 'initial')
RETURNS uuid LANGUAGE sql AS $$
  INSERT INTO payments (tenant_id, person_id, charge_type, provider, payment_method, pretax_amount_minor,
                        total_amount_minor, status, paid_at, refund_amount_minor, refunds_payment_id)
  VALUES (p_tenant, (SELECT id FROM people WHERE tenant_id = p_tenant LIMIT 1), p_type, 'manual', 'cash', p_amount, p_amount, p_status,
          (p_at || ' 12:00')::timestamp AT TIME ZONE 'Asia/Jerusalem', p_refunded, p_refunds)
  RETURNING id;
$$;

DO $$
DECLARE s uuid := (SELECT studio FROM ids); o uuid := (SELECT other_studio FROM ids); orig uuid;
BEGIN
  -- No refund: ₪500 in January 2026.
  PERFORM pg_temp.pay(s, 50000, 'succeeded', '2026-01-10');
  -- Full refund in the same month: ₪500 paid and given back in February.
  orig := pg_temp.pay(s, 50000, 'refunded', '2026-02-05', 50000);
  PERFORM pg_temp.pay(s, -50000, 'succeeded', '2026-02-20', NULL, orig, 'refund');
  -- Part refund: ₪300 paid in March, ₪100 given back in March.
  orig := pg_temp.pay(s, 30000, 'partially_refunded', '2026-03-03', 10000);
  PERFORM pg_temp.pay(s, -10000, 'succeeded', '2026-03-15', NULL, orig, 'refund');
  -- Full refund a month and a year later: ₪400 paid in December 2025, given back in January 2026.
  orig := pg_temp.pay(s, 40000, 'refunded', '2025-12-28', 40000);
  PERFORM pg_temp.pay(s, -40000, 'succeeded', '2026-01-04', NULL, orig, 'refund');
  -- Money that never moved counts nowhere.
  PERFORM pg_temp.pay(s, 70000, 'failed', '2026-01-12');
  PERFORM pg_temp.pay(s, 80000, 'pending', '2026-01-13');
  -- Another studio's money never counts here.
  PERFORM pg_temp.pay(o, 90000, 'succeeded', '2026-01-10');
END $$;

-- Run as the owner: these are the server-side rules, not who may call them (agent-links covers that).

CREATE FUNCTION pg_temp.check_total(p_label text, p_from date, p_to date, p_expected bigint) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE v_summary bigint; v_home bigint;
BEGIN
  SELECT net_revenue_minor INTO v_summary FROM finance_summary_for_tenant((SELECT studio FROM ids), p_from, p_to);
  v_home := studio_paid_between((SELECT studio FROM ids), p_from, p_to);
  IF v_summary <> p_expected THEN
    RAISE EXCEPTION 'FAIL % Finance total: % agorot, expected %', p_label, v_summary, p_expected;
  END IF;
  IF v_home <> p_expected THEN
    RAISE EXCEPTION 'FAIL % Home week figure: % agorot, expected %', p_label, v_home, p_expected;
  END IF;
  RAISE NOTICE 'ok  % = % agorot (Finance total, AI link, Ask OpalSwift, Home)', p_label, p_expected;
END $$;

-- January: ₪500 paid, ₪400 given back for December's payment.
SELECT pg_temp.check_total('January, a refund of last year''s payment', '2026-01-01', '2026-01-31', 10000);
-- February: paid and refunded in full, so nothing.
SELECT pg_temp.check_total('February, refunded in full', '2026-02-01', '2026-02-28', 0);
-- March: ₪300 less ₪100.
SELECT pg_temp.check_total('March, part refund', '2026-03-01', '2026-03-31', 20000);
-- December 2025: the ₪400 still came in that month.
SELECT pg_temp.check_total('December 2025, refunded the next year', '2025-12-01', '2025-12-31', 40000);
-- Payment and its refund in one range: nothing.
SELECT pg_temp.check_total('December to January, payment and refund together', '2025-12-01', '2026-01-31', 50000);
-- The whole time: 500 + 0 + 200 + 0.
SELECT pg_temp.check_total('All of it', '2025-01-01', '2026-12-31', 70000);

-- Every total agrees with the 12-month chart's rule: the sum of every row where money moved.
DO $$
DECLARE v_chart bigint; v_summary bigint;
BEGIN
  SELECT COALESCE(SUM(total_amount_minor), 0) INTO v_chart FROM payments
   WHERE tenant_id = (SELECT studio FROM ids)
     AND status IN ('succeeded', 'partially_refunded', 'refunded', 'disputed');
  SELECT net_revenue_minor INTO v_summary FROM finance_summary_for_tenant((SELECT studio FROM ids), '2025-01-01', '2026-12-31');
  IF v_chart <> v_summary THEN RAISE EXCEPTION 'FAIL chart % and Finance total % disagree', v_chart, v_summary; END IF;
  RAISE NOTICE 'ok  the chart and the Finance total agree';
END $$;


