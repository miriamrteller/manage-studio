-- Set-up offers go out one a week (owner, 23 Dec 2026): with a gap, one place at a time, none
-- while an offer waits for an answer or was paid for within the gap; a decline passes it on.
\o /dev/null
DELETE FROM platform_setup_offers;
DELETE FROM platform_payments;
SET session_replication_role = replica;
INSERT INTO tenants (id, name, subdomain, contact_email, skin, business_preset, signup_source) VALUES
 ('a0000000-0000-4000-8000-0000000000e1','W1','w1','w1@x.test','generic','services','self_serve'),
 ('a0000000-0000-4000-8000-0000000000e2','W2','w2','w2@x.test','generic','services','self_serve'),
 ('a0000000-0000-4000-8000-0000000000e3','W3','w3','w3@x.test','generic','services','self_serve')
ON CONFLICT (id) DO NOTHING;
SET session_replication_role = origin;
INSERT INTO platform_payments (tenant_id, period_month, amount_agorot, status, live_price, updated_at) VALUES
 ('a0000000-0000-4000-8000-0000000000e1', '2027-01-01', 22900, 'succeeded', true, now() - interval '3 days'),
 ('a0000000-0000-4000-8000-0000000000e2', '2027-01-01', 22900, 'succeeded', true, now() - interval '2 days'),
 ('a0000000-0000-4000-8000-0000000000e3', '2027-01-01', 22900, 'succeeded', true, now() - interval '1 day');
\o

DO $$
DECLARE
  n INT;
  t UUID;
BEGIN
  PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', false);
  SELECT count(*) INTO n FROM assign_setup_offers(3, 7, 9900, 39000, 14900, 7);
  IF n <> 1 THEN RAISE EXCEPTION 'FAIL three paid at once, % places given (want 1)', n; END IF;
  SELECT tenant_id INTO t FROM platform_setup_offers;
  IF t <> 'a0000000-0000-4000-8000-0000000000e1' THEN RAISE EXCEPTION 'FAIL not the first payer %', t; END IF;
  RAISE NOTICE 'ok  one place at a time, to the first payer';

  SELECT count(*) INTO n FROM assign_setup_offers(3, 7, 9900, 39000, 14900, 7);
  IF n <> 0 THEN RAISE EXCEPTION 'FAIL a second offer while one waits (%)', n; END IF;
  RAISE NOTICE 'ok  no new offer while one waits for an answer';

  UPDATE platform_setup_offers SET status = 'declined', answered_at = now() WHERE tenant_id = t;
  SELECT count(*) INTO n FROM assign_setup_offers(3, 7, 9900, 39000, 14900, 7);
  IF n <> 1 THEN RAISE EXCEPTION 'FAIL a decline did not pass the place on (%)', n; END IF;
  RAISE NOTICE 'ok  a decline passes the place on straight away';

  UPDATE platform_setup_offers SET status = 'paid', paid_at = now() - interval '2 days'
   WHERE tenant_id = 'a0000000-0000-4000-8000-0000000000e2';
  SELECT count(*) INTO n FROM assign_setup_offers(3, 7, 9900, 39000, 14900, 7);
  IF n <> 0 THEN RAISE EXCEPTION 'FAIL an offer within a week of a paid session (%)', n; END IF;
  RAISE NOTICE 'ok  no new offer within a week of a paid session';

  UPDATE platform_setup_offers SET paid_at = now() - interval '8 days'
   WHERE tenant_id = 'a0000000-0000-4000-8000-0000000000e2';
  SELECT count(*) INTO n FROM assign_setup_offers(3, 7, 9900, 39000, 14900, 7);
  IF n <> 1 THEN RAISE EXCEPTION 'FAIL no offer a week after the paid session (%)', n; END IF;
  RAISE NOTICE 'ok  the next offer goes out a week after the paid session';
END $$;
