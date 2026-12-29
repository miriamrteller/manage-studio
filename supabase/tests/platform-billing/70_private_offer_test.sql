-- Private offer codes: only the owner sets them; the places can't be overrun; a place is held for
-- a studio on trial and freed when the hold runs out; a studio keeps the price it was shown; a
-- studio that had a paid plan can't use one; the public lookup says nothing once it has ended.
\o /dev/null
DELETE FROM platform_setup_offers;
DELETE FROM platform_payments;
SET session_replication_role = replica;
INSERT INTO tenants (id, name, subdomain, contact_email, skin, business_preset, signup_source, trial_ends_at, bookings_close_at) VALUES
 ('a0000000-0000-4000-8000-0000000000f1','P1','priv1','p1@x.test','generic','services','self_serve', now() + interval '14 days', now() + interval '19 days'),
 ('a0000000-0000-4000-8000-0000000000f2','P2','priv2','p2@x.test','generic','services','self_serve', now() + interval '14 days', now() + interval '19 days'),
 ('a0000000-0000-4000-8000-0000000000f3','P3','priv3','p3@x.test','generic','services','self_serve', now() + interval '14 days', now() + interval '19 days');
SET session_replication_role = origin;
\o

DO $$
DECLARE
  owner_id UUID := 'b0000000-0000-4000-8000-0000000000f1';
  admin    UUID := 'b0000000-0000-4000-8000-00000000000e';
  p1 UUID := 'a0000000-0000-4000-8000-0000000000f1';
  p2 UUID := 'a0000000-0000-4000-8000-0000000000f2';
  p3 UUID := 'a0000000-0000-4000-8000-0000000000f3';
  today DATE := (now() AT TIME ZONE 'Asia/Jerusalem')::DATE;
  r RECORD;
  v TEXT;
  n INT;
BEGIN
  PERFORM set_config('request.jwt.claims', '{"role":"authenticated"}', false);
  PERFORM set_config('request.jwt.claim.sub', admin::text, false);
  BEGIN
    PERFORM save_platform_private_offer(100000, NULL, NULL, 5, today);
    RAISE EXCEPTION 'FAIL a studio admin set the offer';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM add_platform_private_code('MINE-1234', 'x');
    RAISE EXCEPTION 'FAIL a studio admin added a code';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM * FROM platform_private_code_list();
    RAISE EXCEPTION 'FAIL a studio admin read the codes';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  PERFORM set_config('request.jwt.claim.sub', owner_id::text, false);
  PERFORM save_platform_private_offer(5100, 52000, 6100, 2, today);
  PERFORM add_platform_private_code(' test-ab12 ', 'Test group');
  RAISE NOTICE 'ok  only the platform owner sets the offer and its codes';

  SELECT * INTO r FROM private_offer_by_code('Test-AB12');
  IF r.monthly_agorot IS DISTINCT FROM 5100 OR r.yearly_agorot IS DISTINCT FROM 52000 OR r.setup_agorot IS DISTINCT FROM 6100 THEN RAISE EXCEPTION 'FAIL lookup %', r; END IF;
  IF EXISTS (SELECT 1 FROM private_offer_by_code('NOPE-0000')) THEN RAISE EXCEPTION 'FAIL unknown code found'; END IF;
  IF claim_private_offer_for(p1, 'NOPE-0000') <> 'unknown_code' THEN RAISE EXCEPTION 'FAIL unknown code used'; END IF;
  RAISE NOTICE 'ok  a code is found however it is typed; an unknown one is not';

  IF claim_private_offer_for(p1, 'test-ab12') <> 'ok' OR claim_private_offer_for(p1, 'test-ab12') <> 'ok' THEN RAISE EXCEPTION 'FAIL claim'; END IF;
  IF claim_private_offer_for(p2, 'test-ab12') <> 'ok' THEN RAISE EXCEPTION 'FAIL second claim'; END IF;
  v := claim_private_offer_for(p3, 'test-ab12');
  IF v <> 'ended' THEN RAISE EXCEPTION 'FAIL more studios than places (%)', v; END IF;
  IF EXISTS (SELECT 1 FROM private_offer_by_code('TEST-AB12')) THEN RAISE EXCEPTION 'FAIL a full offer still shows'; END IF;
  RAISE NOTICE 'ok  the places can''t be overrun, and a full offer looks ended';

  PERFORM save_platform_private_offer(7700, NULL, NULL, 2, today);
  SELECT * INTO r FROM private_offer_for_studio(p1);
  IF r.monthly_agorot IS DISTINCT FROM 5100 OR r.yearly_agorot IS DISTINCT FROM 52000 OR r.setup_agorot IS DISTINCT FROM 6100 THEN RAISE EXCEPTION 'FAIL a shown price changed %', r; END IF;
  RAISE NOTICE 'ok  a studio keeps the prices it was shown';

  UPDATE platform_private_claims SET held_until = now() - interval '1 minute' WHERE tenant_id = p2;
  IF EXISTS (SELECT 1 FROM private_offer_for_studio(p2)) THEN RAISE EXCEPTION 'FAIL price kept after the hold'; END IF;
  IF claim_private_offer_for(p3, 'TEST-AB12') <> 'ok' THEN RAISE EXCEPTION 'FAIL a freed place was not given'; END IF;
  IF claim_private_offer_for(p2, 'TEST-AB12') <> 'ended' THEN RAISE EXCEPTION 'FAIL place given twice'; END IF;
  RAISE NOTICE 'ok  a hold that runs out frees its place';

  INSERT INTO platform_payments (tenant_id, period_month, amount_agorot, status, live_price, private_offer)
  VALUES (p1, '2027-01-01', 11200, 'succeeded', true, true);
  UPDATE platform_private_claims SET held_until = now() - interval '1 minute' WHERE tenant_id = p1;
  IF private_offer_open() THEN RAISE EXCEPTION 'FAIL a paid studio lost its place'; END IF;
  IF EXISTS (SELECT 1 FROM private_offer_for_studio(p1)) THEN RAISE EXCEPTION 'FAIL offered again after paying'; END IF;
  IF claim_private_offer_for(p1, 'TEST-AB12') <> 'not_new' THEN RAISE EXCEPTION 'FAIL used again after paying'; END IF;
  SELECT * INTO r FROM platform_private_code_list();
  IF r.paid <> 1 THEN RAISE EXCEPTION 'FAIL paid count %', r; END IF;
  RAISE NOTICE 'ok  paying keeps the place for good, once per studio';

  PERFORM save_platform_private_offer(5100, 52000, 6100, 50, today - 1);
  IF claim_private_offer_for(p2, 'TEST-AB12') <> 'ended' THEN RAISE EXCEPTION 'FAIL used after the last day'; END IF;
  PERFORM save_platform_private_offer(5100, 52000, 6100, 50, today);
  PERFORM set_platform_private_code_active((SELECT id FROM platform_private_codes), false);
  IF claim_private_offer_for(p2, 'TEST-AB12') <> 'unknown_code' THEN RAISE EXCEPTION 'FAIL a switched-off code worked'; END IF;
  RAISE NOTICE 'ok  the last day and the switch both stop a code';

  PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', false);
  SELECT count(*) INTO n FROM assign_setup_offers(3, 7, 9900, 39000, 14900, 7);
  IF n <> 0 THEN RAISE EXCEPTION 'FAIL a private-price studio was emailed the set-up offer'; END IF;
  RAISE NOTICE 'ok  no set-up offer email for a studio that paid a private price';
END $$;

DO $$
BEGIN
  IF has_table_privilege('anon', 'platform_private_codes', 'SELECT') OR has_table_privilege('authenticated', 'platform_private_codes', 'SELECT')
     OR has_table_privilege('authenticated', 'platform_private_offer', 'SELECT') OR has_table_privilege('authenticated', 'platform_private_claims', 'SELECT')
     OR has_function_privilege('authenticated', 'claim_private_offer_for(uuid,text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'FAIL a browser role reaches the private offer directly';
  END IF;
  RAISE NOTICE 'ok  browser roles reach the offer only through its functions';
END $$;
