-- Emails to studios: who they go to, whose switch counts, and who may read or change them.
-- find_lead_by_phone: one person, one lead, however the number is written.
\o /dev/null
SET session_replication_role = replica;
INSERT INTO tenants (id, name, subdomain, contact_email, skin, business_preset, language_default, sub_status, trial_ends_at) VALUES
 ('a0000000-0000-4000-8000-0000000007a1','Running trial','tips1','t1@x.test','generic','services','he','trialing', now() + interval '5 days'),
 ('a0000000-0000-4000-8000-0000000007a2','Trial over','tips2','t2@x.test','generic','services','en','trialing', now() - interval '5 days'),
 ('a0000000-0000-4000-8000-0000000007a3','Trial over, paying','tips3','t3@x.test','generic','services','en','active', now() - interval '5 days'),
 ('a0000000-0000-4000-8000-0000000007a4','Cancelled','tips4','t4@x.test','generic','services','en','canceled', NULL),
 ('a0000000-0000-4000-8000-0000000007a5','Set up by OpalSwift','tips5','t5@x.test','generic','services','en','trialing', NULL);
INSERT INTO studio_subscriptions (tenant_id, card_token_enc, card_last4) VALUES ('a0000000-0000-4000-8000-0000000007a3', '\x01', '4242');
INSERT INTO auth.users (id, email) VALUES
 ('b0000000-0000-4000-8000-0000000007b0','support@x.test'),
 ('b0000000-0000-4000-8000-0000000007b1','owner@x.test'),
 ('b0000000-0000-4000-8000-0000000007b2','second@x.test'),
 ('b0000000-0000-4000-8000-0000000007b9','platform@x.test');
INSERT INTO user_profiles (id, tenant_id, email, role, language, is_platform_support, created_at) VALUES
 ('b0000000-0000-4000-8000-0000000007b0','a0000000-0000-4000-8000-0000000007a1','support@x.test', ARRAY['tenant_admin'], 'en', true,  now() - interval '9 days'),
 ('b0000000-0000-4000-8000-0000000007b9','a0000000-0000-4000-8000-0000000007a1','platform@x.test', ARRAY['tenant_admin','super_admin'], 'en', false, now() - interval '8 days'),
 ('b0000000-0000-4000-8000-0000000007b1','a0000000-0000-4000-8000-0000000007a1','owner@x.test', ARRAY['tenant_admin'], NULL, false, now() - interval '7 days'),
 ('b0000000-0000-4000-8000-0000000007b2','a0000000-0000-4000-8000-0000000007a1','second@x.test', ARRAY['tenant_admin'], 'en', false, now() - interval '1 day');
INSERT INTO people (id, tenant_id, name, email, user_profile_id) VALUES
 ('c0000000-0000-4000-8000-0000000007c1','a0000000-0000-4000-8000-0000000007a1','Olive Owner','owner@x.test','b0000000-0000-4000-8000-0000000007b1');
INSERT INTO leads (id, tenant_id, name, email, phone, stage, channel, language, created_at) VALUES
 ('10000000-0000-4000-8000-0000000007d1','a0000000-0000-4000-8000-0000000007a1','Old',   NULL,         '050-000 0001', 'new','whatsapp', NULL, now() - interval '3 days'),
 ('10000000-0000-4000-8000-0000000007d2','a0000000-0000-4000-8000-0000000007a1','New',   'n@x.test',   '+972500000001','new','website',  'en', now() - interval '1 day'),
 ('10000000-0000-4000-8000-0000000007d3','a0000000-0000-4000-8000-0000000007a5','Shared','s@x.test',   '0500000009',   'new','instagram','he', now());
SET session_replication_role = origin;
\o

DO $$
DECLARE
  t1 UUID := 'a0000000-0000-4000-8000-0000000007a1';
  f RECORD;
  j JSONB;
BEGIN
  -- Who gets it: the studio's own first admin, never support, the platform owner or a later admin.
  SELECT * INTO f FROM studio_email_facts() WHERE tenant_id = t1;
  IF f.admin_email IS DISTINCT FROM 'owner@x.test' OR f.admin_name IS DISTINCT FROM 'Olive Owner' THEN RAISE EXCEPTION 'FAIL admin: %', f; END IF;
  IF f.language IS DISTINCT FROM 'he' THEN RAISE EXCEPTION 'FAIL language falls back to the studio''s: %', f.language; END IF;
  IF NOT f.tips_on OR NOT f.is_open OR f.shared_lead OR f.sent <> '{}'::jsonb THEN RAISE EXCEPTION 'FAIL defaults: %', f; END IF;
  RAISE NOTICE 'ok  one email per studio, to its own first admin; a lead typed in by hand is not a shared link';

  FOR f IN SELECT x.sub, x.open AS want, s.is_open AS got FROM (VALUES
      ('tips1', true), ('tips2', false), ('tips3', true), ('tips4', false), ('tips5', true)) x(sub, open)
    JOIN studio_email_facts() s ON s.subdomain = x.sub LOOP
    IF f.want <> f.got THEN RAISE EXCEPTION 'FAIL open: % wanted % got %', f.sub, f.want, f.got; END IF;
  END LOOP;
  IF NOT (SELECT shared_lead FROM studio_email_facts() WHERE subdomain = 'tips5') THEN RAISE EXCEPTION 'FAIL shared lead'; END IF;
  IF EXISTS (SELECT 1 FROM studio_email_facts() WHERE subdomain = 'hq') THEN RAISE EXCEPTION 'FAIL HQ is in the list'; END IF;
  RAISE NOTICE 'ok  cancelled studios and trials that ended without a plan are not open; HQ is never listed';

  -- Sent once.
  INSERT INTO platform_studio_email_sends (tenant_id, tip) VALUES (t1, 'lead_forms');
  BEGIN
    INSERT INTO platform_studio_email_sends (tenant_id, tip) VALUES (t1, 'lead_forms');
    RAISE EXCEPTION 'FAIL sent twice';
  EXCEPTION WHEN unique_violation THEN NULL; END;
  IF NOT (SELECT sent ? 'lead_forms' FROM studio_email_facts() WHERE tenant_id = t1) THEN RAISE EXCEPTION 'FAIL sent not shown'; END IF;
  IF (SELECT not_delivered->>'lead_forms' FROM studio_email_facts() WHERE tenant_id = t1) <> 'sending' THEN RAISE EXCEPTION 'FAIL not known to have gone'; END IF;
  UPDATE platform_studio_email_sends SET outcome = 'sent' WHERE tenant_id = t1;
  IF (SELECT not_delivered FROM studio_email_facts() WHERE tenant_id = t1) <> '{}'::jsonb THEN RAISE EXCEPTION 'FAIL delivered'; END IF;
  RAISE NOTICE 'ok  an email is recorded once per studio, with how it ended';

  -- The studio's own switch.
  PERFORM set_config('request.jwt.claim.sub', 'b0000000-0000-4000-8000-0000000007b1', true);
  PERFORM set_studio_tips(t1, false);
  IF (SELECT studio_tips FROM tenants WHERE id = t1) THEN RAISE EXCEPTION 'FAIL switch'; END IF;
  BEGIN
    PERFORM set_studio_tips('a0000000-0000-4000-8000-0000000007a5', false);
    RAISE EXCEPTION 'FAIL another studio''s switch';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    PERFORM platform_studio_emails();
    RAISE EXCEPTION 'FAIL a studio admin read the owner''s page';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    PERFORM save_platform_studio_email('lead_forms', false, 3, 9);
    RAISE EXCEPTION 'FAIL a studio admin changed the owner''s page';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  RAISE NOTICE 'ok  a studio changes only its own switch, and can''t open the owner''s page';

  -- The setup guide's choices are the studio's own.
  PERFORM set_setup_first(t1, 'leads');
  -- One step at a time: another device's skip stays, a second tap adds nothing, and a skip can be taken back.
  PERFORM set_setup_step_skipped(t1, 'leads', true);
  PERFORM set_setup_step_skipped(t1, 'branding', true);
  PERFORM set_setup_step_skipped(t1, 'branding', true);
  PERFORM set_setup_step_skipped(t1, 'leads', false);
  BEGIN
    PERFORM set_setup_step_skipped(t1, 'not a step!', true);
    RAISE EXCEPTION 'FAIL bad step';
  EXCEPTION WHEN check_violation THEN NULL; END;
  SELECT * INTO f FROM studio_email_facts() WHERE tenant_id = t1;
  IF f.setup->>'first' <> 'leads' OR f.setup->'skipped' <> '["branding"]'::jsonb THEN RAISE EXCEPTION 'FAIL setup choices: %', f.setup; END IF;
  IF (f.setup->>'clients')::int <> 1 OR (f.setup->>'leads')::int <> 2 OR (f.setup->>'has_logo')::boolean OR (f.setup->>'levels')::int <> 0 THEN
    RAISE EXCEPTION 'FAIL setup facts: %', f.setup;
  END IF;
  BEGIN
    PERFORM set_setup_first(t1, 'something');
    RAISE EXCEPTION 'FAIL an unknown answer was saved';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    PERFORM set_setup_first('a0000000-0000-4000-8000-0000000007a5', 'leads');
    RAISE EXCEPTION 'FAIL another studio''s answer';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    PERFORM set_setup_step_skipped('a0000000-0000-4000-8000-0000000007a5', 'branding', true);
    RAISE EXCEPTION 'FAIL another studio''s skipped steps';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  -- When it first paid for its plan: payments that went through only.
  IF f.setup->'plan_first_paid_at' <> 'null'::jsonb THEN RAISE EXCEPTION 'FAIL paid before paying: %', f.setup; END IF;
  INSERT INTO platform_payments (tenant_id, period_month, amount_agorot, live_price, status, created_at, paid_at) VALUES
    (t1, '2026-09-01', 100, false, 'succeeded', '2026-09-01T06:00:00Z', '2026-09-01T06:00:00Z'), -- a test payment
    (t1, '2026-10-01', 9900, true, 'failed', '2026-10-01T06:00:00Z', NULL),
    (t1, '2026-11-01', 9900, true, 'succeeded', '2026-10-20T06:00:00Z', '2026-11-01T06:00:00Z'), -- the page opened days before
    (t1, '2026-12-01', 9900, true, 'succeeded', '2026-12-01T06:00:00Z', '2026-12-01T06:00:00Z');
  SELECT * INTO f FROM studio_email_facts() WHERE tenant_id = t1;
  IF (f.setup->>'plan_first_paid_at')::timestamptz IS DISTINCT FROM '2026-11-01T06:00:00Z' THEN RAISE EXCEPTION 'FAIL first payment: %', f.setup; END IF;
  -- The day is written down as a payment goes through, and a later note on it doesn't move it.
  UPDATE platform_payments SET status = 'succeeded' WHERE tenant_id = t1 AND period_month = '2026-10-01';
  IF (SELECT paid_at FROM platform_payments WHERE tenant_id = t1 AND period_month = '2026-10-01') IS DISTINCT FROM now() THEN RAISE EXCEPTION 'FAIL paid_at not written'; END IF;
  UPDATE platform_payments SET status = 'succeeded', error_message = 'late notice' WHERE tenant_id = t1 AND period_month = '2026-11-01';
  IF (SELECT paid_at FROM platform_payments WHERE tenant_id = t1 AND period_month = '2026-11-01') <> '2026-11-01T06:00:00Z' THEN RAISE EXCEPTION 'FAIL paid_at moved'; END IF;
  -- Takbull's keys count as connected, and cards on the way are known.
  IF (f.setup->>'payments_connected')::boolean OR (f.setup->>'cards_asked')::boolean THEN RAISE EXCEPTION 'FAIL connected before it is: %', f.setup; END IF;
  UPDATE tenants SET payment_provider = 'takbull', takbull_api_key_enc = 'x', takbull_api_secret_enc = 'y', card_payments_state = 'waiting' WHERE id = t1;
  SELECT * INTO f FROM studio_email_facts() WHERE tenant_id = t1;
  IF NOT (f.setup->>'payments_connected')::boolean OR NOT (f.setup->>'cards_asked')::boolean THEN RAISE EXCEPTION 'FAIL Takbull not seen: %', f.setup; END IF;
  UPDATE tenants SET payment_provider = 'offline', takbull_api_key_enc = NULL, takbull_api_secret_enc = NULL, card_payments_state = NULL WHERE id = t1;
  SELECT * INTO f FROM studio_email_facts() WHERE tenant_id = t1;
  -- The studio shop's hidden class and order are not steps the studio finished.
  j := f.setup;
  PERFORM private.shop_engagement_id(t1, (SELECT id FROM people WHERE tenant_id = t1 LIMIT 1));
  SELECT * INTO f FROM studio_email_facts() WHERE tenant_id = t1;
  IF f.setup <> j THEN RAISE EXCEPTION 'FAIL the shop counts as a setup step: % then %', j, f.setup; END IF;
  RAISE NOTICE 'ok  the setup guide''s choices are saved on the studio, by its own admin';

  -- The owner's page.
  PERFORM set_config('request.jwt.claim.sub', 'b0000000-0000-4000-8000-0000000007b9', true);
  PERFORM save_platform_studio_email('lead_forms', false, 5, 10);
  PERFORM save_platform_studio_email('lead_forms', true, 4, 11);
  j := platform_studio_emails();
  IF j->'settings' <> '[{"tip":"lead_forms","enabled":true,"send_days":4,"send_hour":11}]'::jsonb THEN RAISE EXCEPTION 'FAIL settings: %', j->'settings'; END IF;
  IF jsonb_array_length(j->'studios') <> (SELECT count(*) FROM studio_email_facts()) THEN RAISE EXCEPTION 'FAIL studios'; END IF;
  BEGIN
    PERFORM save_platform_studio_email('lead_forms', true, 3, 3);
    RAISE EXCEPTION 'FAIL an email in the middle of the night';
  EXCEPTION WHEN check_violation THEN NULL; END;
  PERFORM set_config('request.jwt.claim.sub', '', true);
  RAISE NOTICE 'ok  the owner saves the day, the hour and the switch';

  -- Phone numbers: written any way, and only with the same name (two leads here share a number).
  IF find_lead_by_phone(t1, '972-50-0000001', ' NEW ') <> '10000000-0000-4000-8000-0000000007d2' THEN RAISE EXCEPTION 'FAIL by phone'; END IF;
  IF find_lead_by_phone(t1, '0500000001', 'Old') <> '10000000-0000-4000-8000-0000000007d1' THEN RAISE EXCEPTION 'FAIL the other name'; END IF;
  IF find_lead_by_phone(t1, '0500000001', 'Someone else') IS NOT NULL THEN RAISE EXCEPTION 'FAIL another name'; END IF;
  IF find_lead_by_phone(t1, '0500000002', 'New') IS NOT NULL THEN RAISE EXCEPTION 'FAIL another number'; END IF;
  IF find_lead_by_phone(t1, '12345', 'New') IS NOT NULL OR find_lead_by_phone(t1, NULL, 'New') IS NOT NULL OR find_lead_by_phone(t1, '0500000001', NULL) IS NOT NULL THEN RAISE EXCEPTION 'FAIL short number'; END IF;
  IF find_lead_by_phone('a0000000-0000-4000-8000-0000000007a2', '0500000001', 'New') IS NOT NULL THEN RAISE EXCEPTION 'FAIL another studio''s lead'; END IF;
  RAISE NOTICE 'ok  a lead is found by phone and name, in its own studio only';
END $$;
