-- The osek patur count (31 Dec 2026): received this year by month, after refunds; money from
-- elsewhere; the hidden warning; and who the email at 70% can go to. All studios are made up.
\o /dev/null
SET session_replication_role = replica;
INSERT INTO tenants (id, name, subdomain, contact_email, skin, currency, legal_profile) VALUES
 ('a0000000-0000-4000-8000-0000000009a1','Patur','op1','p1@x.test','generic','ILS','{"business_status":"osek_patur"}'),
 ('a0000000-0000-4000-8000-0000000009a2','Other patur','op2','p2@x.test','generic','ILS','{"business_status":"osek_patur"}'),
 ('a0000000-0000-4000-8000-0000000009a3','Murshe','op3','p3@x.test','generic','ILS','{"business_status":"osek_murshe"}'),
 ('a0000000-0000-4000-8000-0000000009a4','Pounds','op4','p4@x.test','generic','GBP','{"business_status":"osek_patur"}');
INSERT INTO auth.users (id, email) VALUES
 ('b0000000-0000-4000-8000-0000000009b1','admin1@x.test'),
 ('b0000000-0000-4000-8000-0000000009b2','admin2@x.test'),
 ('b0000000-0000-4000-8000-0000000009b3','client@x.test');
INSERT INTO user_profiles (id, tenant_id, email, role) VALUES
 ('b0000000-0000-4000-8000-0000000009b1','a0000000-0000-4000-8000-0000000009a1','admin1@x.test', ARRAY['tenant_admin']),
 ('b0000000-0000-4000-8000-0000000009b2','a0000000-0000-4000-8000-0000000009a2','admin2@x.test', ARRAY['tenant_admin']),
 ('b0000000-0000-4000-8000-0000000009b3','a0000000-0000-4000-8000-0000000009a1','client@x.test', ARRAY['parent']);
SET session_replication_role = origin;
INSERT INTO people (tenant_id, name) VALUES
 ('a0000000-0000-4000-8000-0000000009a1','Client'), ('a0000000-0000-4000-8000-0000000009a2','Client');
\o

CREATE FUNCTION pg_temp.pay(p_tenant uuid, p_amount int, p_status text, p_day date, p_refunds uuid DEFAULT NULL)
RETURNS uuid LANGUAGE sql AS $$
  INSERT INTO payments (tenant_id, person_id, charge_type, provider, payment_method, pretax_amount_minor,
                        total_amount_minor, status, paid_at, refunds_payment_id)
  VALUES (p_tenant, (SELECT id FROM people WHERE tenant_id = p_tenant LIMIT 1), CASE WHEN p_amount < 0 THEN 'refund' ELSE 'initial' END,
          'manual', 'cash', p_amount, p_amount, p_status, (p_day + time '12:00') AT TIME ZONE 'Asia/Jerusalem', p_refunds)
  RETURNING id;
$$;

DO $$
DECLARE
  t1 UUID := 'a0000000-0000-4000-8000-0000000009a1';
  t2 UUID := 'a0000000-0000-4000-8000-0000000009a2';
  today DATE := (now() AT TIME ZONE 'Asia/Jerusalem')::date;
  jan1 DATE := date_trunc('year', today)::date;
  y INT := extract(year FROM today)::int;
  orig UUID; j JSONB; n INT;
BEGIN
  PERFORM pg_temp.pay(t1, 50000, 'succeeded', jan1);
  orig := pg_temp.pay(t1, 30000, 'refunded', jan1);
  PERFORM pg_temp.pay(t1, -30000, 'succeeded', jan1, orig);
  PERFORM pg_temp.pay(t1, 70000, 'failed', jan1);
  PERFORM pg_temp.pay(t1, 11000, 'succeeded', jan1 - 1);   -- last year
  PERFORM pg_temp.pay(t1, 13000, 'succeeded', today + 40); -- not yet
  PERFORM pg_temp.pay(t2, 90000, 'succeeded', jan1);       -- another studio

  PERFORM set_config('request.jwt.claim.sub', 'b0000000-0000-4000-8000-0000000009b1', true);
  j := get_osek_patur_year(t1);
  IF jsonb_array_length(j->'months') <> extract(month FROM today) THEN RAISE EXCEPTION 'FAIL a month for each so far: %', j; END IF;
  IF (SELECT sum(m::bigint) FROM jsonb_array_elements_text(j->'months') m) <> 50000 OR (j->'months'->>0)::bigint <> 50000 THEN
    RAISE EXCEPTION 'FAIL received this year: %', j;
  END IF;
  IF (SELECT sum(m::bigint) FROM jsonb_array_elements_text(j->'months') m) <> studio_paid_between(t1, jan1, today) THEN
    RAISE EXCEPTION 'FAIL not the same as the Finance total: %', j;
  END IF;
  IF j->>'today' <> today::text OR j->>'status' <> 'osek_patur' OR j->>'currency' <> 'ILS'
     OR (j->>'elsewhere_minor')::int <> 0 OR j->>'hidden_step' IS NOT NULL THEN RAISE EXCEPTION 'FAIL facts: %', j; END IF;
  RAISE NOTICE 'ok  this year''s money by month, after refunds, up to today, the same as the Finance total';

  -- The studio's admin saves both, each without touching the other.
  SET LOCAL ROLE authenticated;
  INSERT INTO osek_patur_years (tenant_id, year, elsewhere_minor) VALUES (t1, y, 1800000)
    ON CONFLICT (tenant_id, year) DO UPDATE SET elsewhere_minor = excluded.elsewhere_minor;
  INSERT INTO osek_patur_years (tenant_id, year, hidden_step) VALUES (t1, y, 'close')
    ON CONFLICT (tenant_id, year) DO UPDATE SET hidden_step = excluded.hidden_step;
  BEGIN
    INSERT INTO osek_patur_years (tenant_id, year, elsewhere_minor) VALUES (t2, y, 1);
    RAISE EXCEPTION 'FAIL saved for another studio';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    UPDATE osek_patur_years SET elsewhere_minor = -1 WHERE tenant_id = t1;
    RAISE EXCEPTION 'FAIL a minus amount';
  EXCEPTION WHEN check_violation THEN NULL; END;
  RESET ROLE;
  j := get_osek_patur_year(t1);
  IF (j->>'elsewhere_minor')::int <> 1800000 OR j->>'hidden_step' <> 'close' THEN RAISE EXCEPTION 'FAIL saved: %', j; END IF;
  IF (studio_paid_between(t1, jan1, today)) <> 50000 THEN RAISE EXCEPTION 'FAIL money from elsewhere changed the income'; END IF;
  RAISE NOTICE 'ok  money from elsewhere and the hidden warning are saved apart, for the studio only, and change no other figure';

  BEGIN
    PERFORM get_osek_patur_year(t2);
    RAISE EXCEPTION 'FAIL another studio''s count';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    PERFORM set_osek_patur_emails(t2, false);
    RAISE EXCEPTION 'FAIL another studio''s switch';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('request.jwt.claim.sub', 'b0000000-0000-4000-8000-0000000009b3', true);
  BEGIN
    PERFORM get_osek_patur_year(t1);
    RAISE EXCEPTION 'FAIL a client read the count';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  SET LOCAL ROLE authenticated;
  SELECT count(*) INTO n FROM osek_patur_years;
  RESET ROLE;
  IF n <> 0 THEN RAISE EXCEPTION 'FAIL a client sees the table'; END IF;
  RAISE NOTICE 'ok  only the studio''s own admin reads or changes it';

  -- The email: osek patur studios in shekels, until it went this year, and never when switched off.
  IF (SELECT array_agg(f.tenant_id ORDER BY f.tenant_id) FROM osek_patur_email_facts() f WHERE f.tenant_id::text LIKE 'a0000000-0000-4000-8000-0000000009a%') <> ARRAY[t1, t2] THEN
    RAISE EXCEPTION 'FAIL who it can go to';
  END IF;
  INSERT INTO platform_studio_email_sends (tenant_id, tip) VALUES (t1, 'osek_patur_' || (y - 1));
  IF NOT EXISTS (SELECT 1 FROM osek_patur_email_facts() f WHERE f.tenant_id = t1) THEN RAISE EXCEPTION 'FAIL last year''s email stopped this year''s'; END IF;
  INSERT INTO platform_studio_email_sends (tenant_id, tip) VALUES (t1, 'osek_patur_' || y);
  IF EXISTS (SELECT 1 FROM osek_patur_email_facts() f WHERE f.tenant_id = t1) THEN RAISE EXCEPTION 'FAIL a second email this year'; END IF;
  PERFORM set_config('request.jwt.claim.sub', 'b0000000-0000-4000-8000-0000000009b2', true);
  PERFORM set_osek_patur_emails(t2, false);
  IF EXISTS (SELECT 1 FROM osek_patur_email_facts() f WHERE f.tenant_id = t2) THEN RAISE EXCEPTION 'FAIL switched off'; END IF;
  IF (SELECT count(*) FROM audit_log WHERE tenant_id = t2 AND entity_type = 'osek_patur_emails') <> 1 THEN RAISE EXCEPTION 'FAIL not in the log'; END IF;
  RAISE NOTICE 'ok  once a year, osek patur studios in shekels only, and the studio can switch it off';
  PERFORM set_config('request.jwt.claim.sub', '', true);
END $$;
