-- Sending a saved email: only to people who agreed, once each, at most 50 a day.
-- All names and addresses are made up.
\o /dev/null
CREATE FUNCTION pg_temp.expect(p_ok BOOLEAN, p_label TEXT) RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
  IF p_ok IS DISTINCT FROM true THEN RAISE EXCEPTION 'FAIL %', p_label; END IF;
  RAISE NOTICE 'ok  %', p_label;
END $$;
CREATE FUNCTION pg_temp.refused(p_sql TEXT, p_why TEXT, p_label TEXT) RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE p_sql;
  RAISE EXCEPTION 'FAIL %', p_label;
EXCEPTION WHEN check_violation OR insufficient_privilege THEN
  IF SQLERRM NOT LIKE '%' || p_why || '%' THEN RAISE; END IF;
  RAISE NOTICE 'ok  %', p_label;
END $$;
CREATE FUNCTION pg_temp.states(p_people JSONB DEFAULT NULL) RETURNS TEXT LANGUAGE sql AS $$
  SELECT string_agg((p ->> 'address') || '=' || (p ->> 'state'), ' ' ORDER BY p ->> 'address')
    FROM jsonb_array_elements(platform_saved_email_people('e0000000-0000-4000-8000-000000000901', p_people) -> 'people') p $$;
CREATE FUNCTION pg_temp.send(p_people JSONB DEFAULT NULL, p_agreed TEXT DEFAULT NULL) RETURNS INT LANGUAGE sql AS $$
  SELECT platform_send_saved_email('e0000000-0000-4000-8000-000000000901', 'en', p_people, p_agreed) $$;

SET session_replication_role = replica;
INSERT INTO tenants (id, name, subdomain, contact_email, skin, business_preset, language_default, sub_status, legal_profile)
VALUES ('a0000000-0000-4000-8000-000000000901', 'HQ', 'hq', 'hq@x.test', 'generic', 'services', 'en', 'active', '{"address": "1 Test Street"}');
INSERT INTO auth.users (id, email) VALUES ('b0000000-0000-4000-8000-000000000901', 'owner@x.test'), ('b0000000-0000-4000-8000-000000000902', 'admin@x.test');
INSERT INTO user_profiles (id, tenant_id, email, role) VALUES
  ('b0000000-0000-4000-8000-000000000901', 'a0000000-0000-4000-8000-000000000901', 'owner@x.test', '{super_admin}'),
  ('b0000000-0000-4000-8000-000000000902', 'a0000000-0000-4000-8000-000000000901', 'admin@x.test', '{tenant_admin}');
SET session_replication_role = origin;
INSERT INTO platform_saved_emails (id, name, words) VALUES
  ('e0000000-0000-4000-8000-000000000901', 'News', '{"en": {"subject": "Hi", "html": "<p>Hi</p>"}}');
INSERT INTO leads (id, tenant_id, name, email) SELECT ('c0000000-0000-4000-8000-00000000090' || n)::uuid, 'a0000000-0000-4000-8000-000000000901', 'Lead ' || n, e
  FROM (VALUES (1, 'Yes@x.test'), (2, 'no@x.test'), (3, 'never@x.test')) v(n, e);
INSERT INTO consent_records (tenant_id, lead_id, kind, granted, source, created_at) VALUES
  ('a0000000-0000-4000-8000-000000000901', 'c0000000-0000-4000-8000-000000000901', 'marketing_email', true, 'signup', now() - interval '3 days'),
  ('a0000000-0000-4000-8000-000000000901', 'c0000000-0000-4000-8000-000000000902', 'marketing_email', true, 'signup', now() - interval '3 days'),
  ('a0000000-0000-4000-8000-000000000901', 'c0000000-0000-4000-8000-000000000902', 'marketing_email', false, 'unsubscribe', now() - interval '2 days');

-- Only the owner.
SELECT set_config('request.jwt.claim.sub', 'b0000000-0000-4000-8000-000000000902', false);
SELECT pg_temp.refused('SELECT pg_temp.states()', 'platform owner only', 'an admin cannot see the list');
SELECT pg_temp.refused('SELECT pg_temp.send()', 'platform owner only', 'nor send');
SELECT pg_temp.refused($$SELECT platform_stop_saved_email('e0000000-0000-4000-8000-000000000901')$$, 'platform owner only', 'nor stop one');
SET ROLE authenticated;
SELECT pg_temp.refused('SELECT claim_saved_email_send()', 'permission denied', 'nor take one to send');
RESET ROLE;
SELECT set_config('request.jwt.claim.sub', 'b0000000-0000-4000-8000-000000000901', false);

-- Leads.
SELECT pg_temp.expect(pg_temp.states() = 'never@x.test=new no@x.test=stopped yes@x.test=agreed', 'Leads: where each one stands');
SELECT pg_temp.expect(pg_temp.send() = 1, 'Leads: only the one who agreed');
SELECT pg_temp.expect(pg_temp.send() = 0, 'a second press adds nobody');
SELECT pg_temp.expect(NOT EXISTS (SELECT 1 FROM consent_records WHERE source = 'admin'), 'sending to Leads saves no yes for anyone');

-- A pasted list.
SELECT pg_temp.refused($$SELECT pg_temp.send('[{"email": "new@x.test"}]')$$, 'not_confirmed', 'someone never asked needs the owner to confirm');
SELECT pg_temp.refused($$SELECT pg_temp.send('[{"email": "not an address"}]', 'They agreed')$$, 'bad_address', 'a wrong address is refused');
SELECT pg_temp.refused($$SELECT pg_temp.send('[]', 'They agreed')$$, 'list_size', 'an empty list is refused');
SELECT pg_temp.expect(pg_temp.send('[{"email": "New@x.test", "name": "New One"}, {"email": "new@x.test"}, {"email": "no@x.test"}, {"email": "never@x.test"}, {"email": "yes@x.test"}]', 'They agreed') = 2,
  'pasted: the two never asked, once each; not who said no, nor who has it');
SELECT pg_temp.expect((SELECT count(*) = 2 AND bool_and(granted AND wording = 'They agreed' AND recorded_by = 'b0000000-0000-4000-8000-000000000901') FROM consent_records WHERE source = 'admin'),
  'the confirmed yes is saved, in the words shown and by whom');
SELECT pg_temp.expect((SELECT count(*) = 1 FROM leads WHERE email = 'new@x.test' AND name = 'New One'), 'a new address is one lead');
SELECT pg_temp.expect((SELECT count(*) = 1 FROM leads WHERE email = 'never@x.test'), 'a lead we had is not made twice');
SELECT pg_temp.expect(private.news_answer('NO@x.test') = 'no', 'a no stays a no');
SELECT pg_temp.refused($$SELECT platform_send_saved_email('e0000000-0000-4000-8000-000000000901', 'he')$$, 'not_found', 'nor a language the email does not have');

-- Studios: one that switched OpalSwift's emails off, one that cancelled, one that is open.
SET session_replication_role = replica;
INSERT INTO tenants (id, name, subdomain, contact_email, skin, business_preset, language_default, sub_status, studio_tips)
SELECT ('a0000000-0000-4000-8000-00000000091' || n)::uuid, 'Studio ' || n, 'sends' || n, n || '@x.test', 'generic', 'services', 'en', st, tips
  FROM (VALUES (1, 'active', false), (2, 'canceled', true), (3, 'active', true)) v(n, st, tips);
INSERT INTO auth.users (id, email) SELECT ('b0000000-0000-4000-8000-00000000091' || n)::uuid, 'studio' || n || '@x.test' FROM generate_series(1, 3) n;
INSERT INTO user_profiles (id, tenant_id, email, role)
SELECT ('b0000000-0000-4000-8000-00000000091' || n)::uuid, ('a0000000-0000-4000-8000-00000000091' || n)::uuid, 'studio' || n || '@x.test', '{tenant_admin}' FROM generate_series(1, 3) n;
SET session_replication_role = origin;
SELECT pg_temp.expect(pg_temp.states('[{"email": "studio1@x.test"}, {"email": "studio2@x.test"}, {"email": "studio3@x.test"}]') = 'studio1@x.test=stopped studio2@x.test=stopped studio3@x.test=new',
  'a studio that switched emails off or cancelled is left out');

-- The sender.
INSERT INTO consent_records (tenant_id, lead_id, kind, granted, source, created_at)
SELECT tenant_id, id, 'marketing_email', false, 'unsubscribe', now() + interval '1 second' FROM leads WHERE email = 'never@x.test';
CREATE TEMP TABLE took AS SELECT claim_saved_email_send() AS c FROM generate_series(1, 4);
SELECT pg_temp.expect((SELECT array_agg(c ->> 'address' ORDER BY c ->> 'address') FROM took WHERE c IS NOT NULL) = ARRAY['new@x.test', 'yes@x.test'], 'each is taken once, and not who said stop since');
SELECT pg_temp.expect((SELECT bool_and(c ->> 'lead_id' IS NOT NULL AND c -> 'words' ? 'en' AND (c ->> 'attempts')::int = 1) FROM took WHERE c IS NOT NULL), 'with what the email and its stop link need');
SELECT pg_temp.expect((SELECT status = 'skipped' FROM platform_saved_email_sends WHERE address = 'never@x.test'), 'who said stop is left out');
UPDATE platform_saved_email_sends SET status = 'sent' WHERE address = 'yes@x.test';
UPDATE platform_saved_email_sends SET status = 'waiting' WHERE address = 'new@x.test';
SELECT pg_temp.expect(claim_saved_email_send() IS NULL, 'a refused one waits');
SELECT pg_temp.expect(platform_saved_emails() -> 0 -> 'sends' = '{"sent": 1, "waiting": 1, "unsure": 0, "not_sent": 0}', 'the owner sees how far it got');
SELECT pg_temp.expect(platform_stop_saved_email('e0000000-0000-4000-8000-000000000901') = 1, 'stop takes back what has not gone');
SELECT pg_temp.expect((SELECT count(*) = 1 FROM platform_saved_email_sends WHERE status = 'sent'), 'and keeps what has');

-- 50 a day.
SELECT pg_temp.expect(pg_temp.send((SELECT jsonb_agg(jsonb_build_object('email', 'many' || n || '@x.test')) FROM generate_series(1, 60) n), 'They agreed') = 60, 'a long list waits its turn');
DO $$ DECLARE n INT := 0; BEGIN
  WHILE claim_saved_email_send() IS NOT NULL LOOP n := n + 1; END LOOP;
  PERFORM pg_temp.expect(n = 49, 'at most 50 a day, with the one before');
END $$;
UPDATE platform_saved_email_sends SET tried_at = tried_at - interval '1 day' WHERE tried_at IS NOT NULL;
SELECT pg_temp.expect(claim_saved_email_send() IS NOT NULL, 'the rest go the next day');

-- Adding and changing one.
SELECT pg_temp.expect(platform_save_saved_email(NULL, 'Second', 'en', 'Hi', '<p>Hi</p>') IS NOT NULL, 'the owner adds one');
SELECT pg_temp.refused($$SELECT platform_save_saved_email(NULL, 'Second', 'en', 'Hi', '<p>Hi</p>')$$, 'name_taken', 'a second press adds no second one');
SELECT pg_temp.expect(platform_save_saved_email(id, 'Second', 'he', 'Hi he', '<p>He</p>') = id, 'and its other language') FROM platform_saved_emails WHERE name = 'Second';
SELECT pg_temp.expect((SELECT words ? 'en' AND words -> 'he' ->> 'subject' = 'Hi he' FROM platform_saved_emails WHERE name = 'Second'), 'both are kept');
SELECT pg_temp.refused($$SELECT platform_save_saved_email(NULL, 'Third', 'en', ' ', '<p>Hi</p>')$$, 'bad_words', 'no subject, no email');
SELECT set_config('request.jwt.claim.sub', 'b0000000-0000-4000-8000-000000000902', false);
SELECT pg_temp.refused($$SELECT platform_save_saved_email(NULL, 'Mine', 'en', 'Hi', '<p>Hi</p>')$$, 'platform owner only', 'an admin adds none');
SELECT pg_temp.refused('SELECT platform_saved_emails()', 'platform owner only', 'nor sees them');
