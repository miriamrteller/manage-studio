-- Founder places and the set-up call: only the owner gives places; a code works for its own email
-- only, once; the places can't be overrun; an unused or run-out place is free again; a studio keeps
-- the price it was given; the free call is an HQ coupon for that email; what was paid for the call
-- comes off the first plan payment once.
\o /dev/null
DELETE FROM platform_setup_offers;
DELETE FROM platform_payments;
SET session_replication_role = replica;
DELETE FROM tenants WHERE subdomain = 'hq';
INSERT INTO tenants (id, name, subdomain, contact_email, skin, business_preset, signup_source, trial_ends_at, bookings_close_at) VALUES
 ('a0000000-0000-4000-8000-0000000000f0','HQ','hq','hq@x.test','generic','services','operator', NULL, NULL),
 ('a0000000-0000-4000-8000-0000000000f1','P1','priv1','p1@x.test','generic','services','self_serve', now() + interval '14 days', now() + interval '19 days'),
 ('a0000000-0000-4000-8000-0000000000f2','P2','priv2','P2@x.test','generic','services','self_serve', now() + interval '14 days', now() + interval '19 days'),
 ('a0000000-0000-4000-8000-0000000000f3','P3','priv3','p3@x.test','generic','services','self_serve', now() + interval '14 days', now() + interval '19 days');
INSERT INTO auth.users (id, email) VALUES ('b0000000-0000-4000-8000-0000000000a1', 'p1@x.test');
INSERT INTO user_profiles (id, tenant_id, email, role) VALUES
 ('b0000000-0000-4000-8000-0000000000a1','a0000000-0000-4000-8000-0000000000f1','p1@x.test', ARRAY['tenant_admin']);
INSERT INTO tenant_scheduling_settings (tenant_id, is_booking_enabled, booking_window_days, advance_notice_hrs, slot_duration_mins, buffer_mins)
VALUES ('a0000000-0000-4000-8000-0000000000f0', true, 30, 0, 20, 10);
INSERT INTO offerings (id, tenant_id, name, offering_type, status, is_public, online_booking, price_minor, currency, duration_mins)
VALUES ('c0000000-0000-4000-8000-0000000000f0','a0000000-0000-4000-8000-0000000000f0','Set-up call','appointment','active', true, true, 4900,'ILS',20);
SET session_replication_role = origin;
\o

DO $$
DECLARE
  hq       UUID := 'a0000000-0000-4000-8000-0000000000f0';
  call_id  UUID := 'c0000000-0000-4000-8000-0000000000f0';
  owner_id UUID := 'b0000000-0000-4000-8000-0000000000f1';
  admin    UUID := 'b0000000-0000-4000-8000-00000000000e';
  dana     UUID := 'b0000000-0000-4000-8000-0000000000a1';
  p1 UUID := 'a0000000-0000-4000-8000-0000000000f1';
  p2 UUID := 'a0000000-0000-4000-8000-0000000000f2';
  p3 UUID := 'a0000000-0000-4000-8000-0000000000f3';
  today DATE := (now() AT TIME ZONE 'Asia/Jerusalem')::DATE;
  r RECORD;
  c RECORD;
  v TEXT;
  n INT;
  place1 UUID;
  person UUID;
  eng UUID;
  pay UUID;
BEGIN
  PERFORM set_config('request.jwt.claims', '{"role":"authenticated"}', false);
  PERFORM set_config('request.jwt.claim.sub', admin::text, false);
  FOREACH v IN ARRAY ARRAY[
    'SELECT save_platform_founder_offer(100000, 5)', 'SELECT add_platform_founder_place(''x@x.test'', ''MINE-1234'', current_date)',
    'SELECT * FROM platform_founder_places()', 'SELECT * FROM platform_founder_offer()', 'SELECT end_platform_founder_place(gen_random_uuid())',
    'SELECT * FROM platform_setup_call_choices()', 'SELECT save_platform_setup_call(NULL)'] LOOP
    BEGIN
      EXECUTE v;
      RAISE EXCEPTION 'FAIL a studio admin could run %', v;
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
  END LOOP;
  RAISE NOTICE 'ok  only the platform owner sets the price, the places and the set-up call';

  PERFORM set_config('request.jwt.claim.sub', owner_id::text, false);
  BEGIN
    PERFORM add_platform_founder_place('p1@x.test', 'FOUNDER-AB12', today);
    RAISE EXCEPTION 'FAIL a place before there is a price';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'founder_offer_not_set' THEN RAISE; END IF;
  END;
  PERFORM save_platform_founder_offer(5100, 2);
  place1 := add_platform_founder_place(' P1@X.test ', ' founder-ab12 ', today);
  IF add_platform_founder_place('p1@x.test', 'FOUNDER-ZZ99', today) <> place1 THEN RAISE EXCEPTION 'FAIL a second place for one email'; END IF;
  PERFORM add_platform_founder_place('p2@x.test', 'FOUNDER-CD34', today);
  BEGIN
    PERFORM add_platform_founder_place('p3@x.test', 'FOUNDER-EF56', today);
    RAISE EXCEPTION 'FAIL more places than there are';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'founder_no_places' THEN RAISE; END IF;
  END;
  RAISE NOTICE 'ok  one place for one email, and never more places than there are';

  SELECT * INTO r FROM private_offer_by_code('Founder-AB12');
  IF r.monthly_agorot IS DISTINCT FROM 5100 OR r.free_call THEN RAISE EXCEPTION 'FAIL lookup %', r; END IF;
  IF EXISTS (SELECT 1 FROM private_offer_by_code('NOPE-0000')) THEN RAISE EXCEPTION 'FAIL unknown code found'; END IF;

  -- Choosing the set-up call makes the free call of every running place.
  SELECT count(*) INTO n FROM platform_setup_call_choices() x WHERE x.offering_id = call_id AND NOT x.chosen;
  IF n <> 1 THEN RAISE EXCEPTION 'FAIL the HQ package is not a choice'; END IF;
  PERFORM save_platform_setup_call(call_id);
  SELECT d.* INTO c FROM class_discount_coupons d WHERE d.tenant_id = hq AND d.code = 'FOUNDER-AB12';
  IF c.value <> 100 OR c.unit <> 'percent' OR c.only_email <> 'p1@x.test' OR c.max_uses <> 1 OR NOT c.active OR c.valid_until <> today THEN RAISE EXCEPTION 'FAIL free call coupon %', c; END IF;
  IF NOT (SELECT free_call FROM private_offer_by_code('FOUNDER-AB12')) OR NOT (SELECT free_call FROM platform_founder_offer()) THEN RAISE EXCEPTION 'FAIL free call not said'; END IF;
  RAISE NOTICE 'ok  a founder code is also one free set-up call, for that email';

  IF claim_private_offer_for(p1, 'NOPE-0000') <> 'unknown_code' THEN RAISE EXCEPTION 'FAIL unknown code used'; END IF;
  IF claim_private_offer_for(p3, 'founder-ab12') <> 'other_email' THEN RAISE EXCEPTION 'FAIL used by another email'; END IF;
  IF claim_private_offer_for(p1, 'founder-ab12') <> 'ok' OR claim_private_offer_for(p1, 'founder-ab12') <> 'ok' THEN RAISE EXCEPTION 'FAIL claim'; END IF;
  -- A studio's own address, however it is typed.
  IF claim_private_offer_for(p2, 'FOUNDER-CD34') <> 'ok' THEN RAISE EXCEPTION 'FAIL second claim'; END IF;
  IF EXISTS (SELECT 1 FROM private_offer_by_code('FOUNDER-AB12')) THEN RAISE EXCEPTION 'FAIL a used code still shows'; END IF;
  RAISE NOTICE 'ok  a code works for its own email only, and once';

  PERFORM save_platform_founder_offer(7700, 2);
  IF (SELECT monthly_agorot FROM private_offer_for_studio(p1)) IS DISTINCT FROM 5100 THEN RAISE EXCEPTION 'FAIL a given price changed'; END IF;
  RAISE NOTICE 'ok  a studio keeps the price it was given';

  -- The set-up steps: the call, free for the founder, while there are free times.
  PERFORM set_config('request.jwt.claim.sub', dana::text, false);
  SELECT * INTO r FROM my_setup_call();
  IF r.offering_id IS DISTINCT FROM call_id OR r.free_code IS DISTINCT FROM 'FOUNDER-AB12' OR r.email <> 'p1@x.test' OR r.duration_mins <> 20 OR NOT r.comes_off_plan THEN
    RAISE EXCEPTION 'FAIL the set-up call is not offered %', r;
  END IF;
  IF (SELECT monthly_agorot FROM my_private_offer()) <> 5100 THEN RAISE EXCEPTION 'FAIL my price'; END IF;
  UPDATE tenant_scheduling_settings SET bookable_until = today - 1 WHERE tenant_id = hq;
  IF EXISTS (SELECT 1 FROM my_setup_call()) THEN RAISE EXCEPTION 'FAIL offered with no dates left'; END IF;
  UPDATE tenant_scheduling_settings SET bookable_until = NULL WHERE tenant_id = hq;
  RAISE NOTICE 'ok  the set-up steps offer the call only while it has free times';

  -- A paid call comes off the first plan payment, less anything given back, once.
  SET LOCAL session_replication_role = replica;
  INSERT INTO people (tenant_id, name, email, status) VALUES (hq, 'Dana P', 'P1@x.test', 'active') RETURNING id INTO person;
  INSERT INTO engagements (tenant_id, person_id, offering_id, status, booked_starts_at, booked_ends_at)
  VALUES (hq, person, call_id, 'active', now() + interval '1 day', now() + interval '1 day 20 minutes') RETURNING id INTO eng;
  INSERT INTO payments (tenant_id, person_id, engagement_id, charge_type, provider, provider_payment_ref, payment_method, pretax_amount_minor, vat_rate, vat_amount_minor, total_amount_minor, currency, status, paid_at)
  VALUES (hq, person, eng, 'initial', 'takbull', 'call-1', 'card', 4900, 0, 0, 4900, 'ILS', 'succeeded', now()) RETURNING id INTO pay;
  SET LOCAL session_replication_role = origin;
  IF my_setup_call_credit() <> 4900 THEN RAISE EXCEPTION 'FAIL credit %', my_setup_call_credit(); END IF;
  IF EXISTS (SELECT 1 FROM my_setup_call()) THEN RAISE EXCEPTION 'FAIL offered again after booking'; END IF;
  IF EXISTS (SELECT 1 FROM setup_call_credit_for(p3)) THEN RAISE EXCEPTION 'FAIL another studio got the credit'; END IF;
  SET LOCAL session_replication_role = replica;
  UPDATE payments SET status = 'partially_refunded', refund_amount_minor = 900 WHERE id = pay;
  IF my_setup_call_credit() <> 4000 THEN RAISE EXCEPTION 'FAIL credit after a part refund'; END IF;
  UPDATE payments SET status = 'refunded', refund_amount_minor = 4900 WHERE id = pay;
  IF my_setup_call_credit() <> 0 THEN RAISE EXCEPTION 'FAIL credit after a refund'; END IF;
  UPDATE payments SET status = 'succeeded', refund_amount_minor = NULL WHERE id = pay;
  SET LOCAL session_replication_role = origin;
  RAISE NOTICE 'ok  what was paid for the call comes off, less what was given back';

  PERFORM set_config('request.jwt.claim.sub', owner_id::text, false);
  SELECT * INTO r FROM platform_founder_places() x WHERE x.id = place1;
  IF r.studio <> 'open' OR r.studio_name <> 'P1' OR r.call <> 'booked' OR NOT r.running THEN RAISE EXCEPTION 'FAIL list %', r; END IF;

  UPDATE platform_private_claims SET held_until = now() - interval '1 minute' WHERE tenant_id = p2;
  IF EXISTS (SELECT 1 FROM private_offer_for_studio(p2)) THEN RAISE EXCEPTION 'FAIL price kept after the hold'; END IF;
  IF (SELECT used FROM platform_founder_offer()) <> 1 THEN RAISE EXCEPTION 'FAIL a run-out place is not free'; END IF;
  PERFORM add_platform_founder_place('p3@x.test', 'FOUNDER-EF56', today + 14);
  IF claim_private_offer_for(p2, 'FOUNDER-CD34') <> 'ended' THEN RAISE EXCEPTION 'FAIL a run-out place used again'; END IF;
  RAISE NOTICE 'ok  a place that runs out is free again';

  INSERT INTO platform_payments (tenant_id, period_month, amount_agorot, status, live_price, private_offer, setup_call_agorot, setup_call_payment_id)
  VALUES (p1, '2027-01-01', 1100, 'succeeded', true, true, 4900, pay);
  UPDATE platform_private_claims SET held_until = now() - interval '1 minute' WHERE tenant_id = p1;
  SELECT * INTO r FROM platform_founder_places() x WHERE x.id = place1;
  IF r.studio <> 'paying' OR NOT r.running THEN RAISE EXCEPTION 'FAIL a paid studio lost its place'; END IF;
  IF EXISTS (SELECT 1 FROM setup_call_credit_for(p1)) THEN RAISE EXCEPTION 'FAIL the call came off twice'; END IF;
  IF EXISTS (SELECT 1 FROM private_offer_for_studio(p1)) OR claim_private_offer_for(p1, 'FOUNDER-AB12') <> 'not_new' THEN RAISE EXCEPTION 'FAIL offered again after paying'; END IF;
  RAISE NOTICE 'ok  paying keeps the place for good, and the call comes off once';

  SELECT x.id INTO place1 FROM platform_founder_places() x WHERE x.code = 'FOUNDER-EF56';
  PERFORM end_platform_founder_place(place1);
  IF claim_private_offer_for(p3, 'FOUNDER-EF56') <> 'ended' OR (SELECT active FROM class_discount_coupons WHERE tenant_id = hq AND code = 'FOUNDER-EF56') THEN
    RAISE EXCEPTION 'FAIL an ended place still works';
  END IF;
  PERFORM add_platform_founder_place('p3@x.test', 'FOUNDER-GH78', today);
  UPDATE platform_private_codes SET last_day = today - 1 WHERE code = 'FOUNDER-GH78';
  IF claim_private_offer_for(p3, 'FOUNDER-GH78') <> 'ended' THEN RAISE EXCEPTION 'FAIL used after its last day'; END IF;
  PERFORM add_platform_founder_place('p3@x.test', 'FOUNDER-JK78', today);
  RAISE NOTICE 'ok  ending a place, or its last day, stops the code and frees the place';

  PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', false);
  SELECT count(*) INTO n FROM assign_setup_offers(3, 7, 9900, 39000, 14900, 7);
  IF n <> 0 THEN RAISE EXCEPTION 'FAIL a founder was emailed the set-up offer'; END IF;
  RAISE NOTICE 'ok  no set-up offer email for a founder that paid';
END $$;

DO $$
BEGIN
  IF has_table_privilege('authenticated', 'platform_private_codes', 'SELECT') OR has_table_privilege('anon', 'platform_private_codes', 'SELECT')
     OR has_table_privilege('authenticated', 'platform_private_offer', 'SELECT') OR has_table_privilege('authenticated', 'platform_private_claims', 'SELECT')
     OR has_table_privilege('authenticated', 'platform_setup_calls', 'SELECT')
     OR has_function_privilege('authenticated', 'claim_private_offer_for(uuid,text)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'setup_call_credit_for(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'FAIL a browser role reaches the founder places directly';
  END IF;
  RAISE NOTICE 'ok  browser roles reach the founder places only through their functions';
END $$;
