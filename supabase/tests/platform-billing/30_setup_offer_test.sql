-- The set-up offer: places go to the first studios whose first REAL plan payment went through
-- (not ₪1 tests, not studios OpalSwift set up), in order of that payment; never more than 3 open
-- or taken; a declined or expired place passes to the next paying studio; a studio that already
-- paid the full set-up gets a refund place instead. Only the service role assigns places.
\o /dev/null
SET session_replication_role = replica;
INSERT INTO tenants (id, name, subdomain, contact_email, skin, business_preset, signup_source) VALUES
 ('a0000000-0000-4000-8000-0000000000c1','S1','s1','s1@x.test','generic','services','self_serve'),
 ('a0000000-0000-4000-8000-0000000000c2','S2','s2','s2@x.test','generic','services','self_serve'),
 ('a0000000-0000-4000-8000-0000000000c3','S3','s3','s3@x.test','generic','services','self_serve'),
 ('a0000000-0000-4000-8000-0000000000c4','S4','s4','s4@x.test','generic','services','self_serve'),
 ('a0000000-0000-4000-8000-0000000000c5','S5','s5','s5@x.test','generic','services','self_serve'),
 ('a0000000-0000-4000-8000-0000000000c6','S6','s6','s6@x.test','generic','services','self_serve');
SET session_replication_role = origin;
-- Operator studio (…01, from the seed) pays for real first; it must never get a place.
INSERT INTO platform_payments (tenant_id, period_month, amount_agorot, status, live_price, updated_at) VALUES
 ('a0000000-0000-4000-8000-000000000001', '2027-06-01', 22900, 'succeeded', true,  now() - interval '10 days'),
 -- S6 only ever paid a ₪1 test: no place.
 ('a0000000-0000-4000-8000-0000000000c6', '2027-01-01', 100,   'succeeded', false, now() - interval '9 days'),
 -- S2 pays before S1; S3 paid the full set-up with its plan; S4 failed, then paid later.
 ('a0000000-0000-4000-8000-0000000000c2', '2027-01-01', 22900, 'succeeded', true,  now() - interval '8 days'),
 ('a0000000-0000-4000-8000-0000000000c1', '2027-01-01', 22900, 'succeeded', true,  now() - interval '7 days'),
 ('a0000000-0000-4000-8000-0000000000c4', '2027-01-01', 22900, 'failed',    true,  now() - interval '7 days'),
 ('a0000000-0000-4000-8000-0000000000c5', '2027-01-01', 22900, 'succeeded', true,  now() - interval '2 days'),
 ('a0000000-0000-4000-8000-0000000000c4', '2027-02-01', 22900, 'succeeded', true,  now() - interval '1 day');
INSERT INTO platform_payments (tenant_id, period_month, amount_agorot, setup_agorot, status, live_price, updated_at) VALUES
 ('a0000000-0000-4000-8000-0000000000c3', '2027-01-01', 61900, 39000, 'succeeded', true, now() - interval '6 days');
\o

DO $$
DECLARE
  n INT;
  r RECORD;
  got TEXT;
BEGIN
  -- Only the service role assigns places.
  PERFORM set_config('request.jwt.claims', '{"role":"authenticated"}', false);
  BEGIN
    PERFORM * FROM assign_setup_offers(3, 7, 9900, 39000, 14900);
    RAISE EXCEPTION 'FAIL a signed-in user assigned places';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  RAISE NOTICE 'ok  only the service role assigns places';

  PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', false);
  SELECT string_agg(t.subdomain || ':' || o.kind || ':' || o.status, ',' ORDER BY o.offered_at, t.subdomain) INTO got
    FROM assign_setup_offers(3, 7, 9900, 39000, 14900) o JOIN tenants t ON t.id = o.tenant_id;
  IF got IS DISTINCT FROM 's1:offer:open,s2:offer:open,s3:refund:paid' THEN RAISE EXCEPTION 'FAIL first places: %', got; END IF;
  SELECT * INTO r FROM platform_setup_offers WHERE kind = 'refund';
  IF r.refund_agorot <> 29100 OR r.expires_at IS NOT NULL THEN RAISE EXCEPTION 'FAIL refund place %', r; END IF;
  SELECT count(*) INTO n FROM platform_setup_offers WHERE kind = 'offer' AND expires_at BETWEEN now() + interval '6 days 23 hours' AND now() + interval '7 days 1 hour';
  IF n <> 2 THEN RAISE EXCEPTION 'FAIL offers end in 7 days (%)', n; END IF;
  RAISE NOTICE 'ok  the first 3 real payers get places; tests and operator studios do not; a full set-up payer gets a refund';

  -- Running again gives nothing: all 3 places are open or taken.
  SELECT count(*) INTO n FROM assign_setup_offers(3, 7, 9900, 39000, 14900);
  IF n <> 0 THEN RAISE EXCEPTION 'FAIL a fourth place was given (%)', n; END IF;
  RAISE NOTICE 'ok  never more than 3 open or taken';

  -- S2 declines, S1's offer runs out: the places go to S4 (first real payment 1 day ago) and S5
  -- in order of first real payment: S5 (2 days ago) before S4.
  UPDATE platform_setup_offers SET status = 'declined', answered_at = now()
   WHERE tenant_id = 'a0000000-0000-4000-8000-0000000000c2';
  UPDATE platform_setup_offers SET expires_at = now() - interval '1 minute'
   WHERE tenant_id = 'a0000000-0000-4000-8000-0000000000c1';
  SELECT string_agg(t.subdomain, ',' ORDER BY t.subdomain) INTO got
    FROM assign_setup_offers(3, 7, 9900, 39000, 14900) o JOIN tenants t ON t.id = o.tenant_id;
  IF got IS DISTINCT FROM 's4,s5' THEN RAISE EXCEPTION 'FAIL passed-on places: %', got; END IF;
  SELECT status INTO got FROM platform_setup_offers WHERE tenant_id = 'a0000000-0000-4000-8000-0000000000c1';
  IF got <> 'expired' THEN RAISE EXCEPTION 'FAIL unanswered offer not ended: %', got; END IF;
  SELECT count(*) INTO n FROM platform_setup_offers WHERE status IN ('open', 'accepted', 'paid');
  IF n <> 3 THEN RAISE EXCEPTION 'FAIL places open or taken: %', n; END IF;
  RAISE NOTICE 'ok  a declined or expired place passes to the next paying studio';

  -- A studio never gets a second place.
  UPDATE platform_setup_offers SET status = 'declined' WHERE tenant_id = 'a0000000-0000-4000-8000-0000000000c4';
  SELECT count(*) INTO n FROM assign_setup_offers(3, 7, 9900, 39000, 14900);
  IF n <> 0 THEN RAISE EXCEPTION 'FAIL a studio got a second place, or the test payer did (%)', n; END IF;
  RAISE NOTICE 'ok  no studio gets a second place';
END $$;

-- The admin sees their own offer; another studio's admin sees nothing.
DO $$
DECLARE
  r RECORD;
  n INT;
BEGIN
  INSERT INTO auth.users (id, email) VALUES ('b0000000-0000-4000-8000-0000000000c5', 's5admin@x.test') ON CONFLICT DO NOTHING;
  INSERT INTO user_profiles (id, tenant_id, role, email)
  VALUES ('b0000000-0000-4000-8000-0000000000c5', 'a0000000-0000-4000-8000-0000000000c5', '{tenant_admin}', 's5admin@x.test')
  ON CONFLICT (id) DO UPDATE SET tenant_id = EXCLUDED.tenant_id, role = EXCLUDED.role;
  PERFORM set_config('request.jwt.claims', '{"role":"authenticated"}', false);
  PERFORM set_config('request.jwt.claim.sub', 'b0000000-0000-4000-8000-0000000000c5', false);
  SELECT * INTO r FROM my_setup_offer();
  IF r.kind <> 'offer' OR r.status <> 'open' OR r.price_agorot <> 9900 THEN RAISE EXCEPTION 'FAIL own offer %', r; END IF;
  PERFORM set_config('request.jwt.claim.sub', 'b0000000-0000-4000-8000-00000000000e', false);
  SELECT count(*) INTO n FROM my_setup_offer();
  IF n <> 0 THEN RAISE EXCEPTION 'FAIL another studio saw an offer'; END IF;
  IF has_table_privilege('authenticated', 'platform_setup_offers', 'SELECT')
     OR has_table_privilege('anon', 'platform_setup_offers', 'SELECT') THEN
    RAISE EXCEPTION 'FAIL a browser role can read the offers';
  END IF;
  RAISE NOTICE 'ok  an admin sees only their own offer; the table is closed';
END $$;
