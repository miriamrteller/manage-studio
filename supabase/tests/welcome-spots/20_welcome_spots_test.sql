-- Welcome places: the first studios from one link, never past the number, each with its free time.
-- All names and addresses are made up.
\o /dev/null
CREATE FUNCTION pg_temp.expect(p_ok BOOLEAN, p_label TEXT) RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
  IF p_ok IS DISTINCT FROM true THEN RAISE EXCEPTION 'FAIL %', p_label; END IF;
  RAISE NOTICE 'ok  %', p_label;
END $$;
CREATE FUNCTION pg_temp.id(n INT) RETURNS UUID LANGUAGE sql AS $$ SELECT ('a0000000-0000-4000-8000-0000000008' || lpad(n::text, 2, '0'))::uuid $$;

SET session_replication_role = replica;
-- 1 to 4 came from the link, in that order; 5 from another; 6 has a card; 7 has no trial; 8 is long free.
INSERT INTO tenants (id, name, subdomain, contact_email, skin, business_preset, language_default, sub_status, signup_from, created_at, trial_ends_at, bookings_close_at, trial_emails_sent)
SELECT pg_temp.id(n), 'Studio ' || n, 'welcome' || n, n || '@x.test', 'generic', 'services', 'en', 'trialing',
       CASE WHEN n = 5 THEN 'other' ELSE 'street' END, now() - interval '9 hours' + n * interval '1 hour',
       CASE n WHEN 7 THEN NULL WHEN 8 THEN now() + interval '300 days' ELSE now() + interval '14 days' END,
       CASE WHEN n < 7 THEN now() + interval '28 days' END, '{before}'
  FROM generate_series(1, 8) n;
INSERT INTO auth.users (id, email) SELECT gen_random_uuid(), 'w' || n || '@x.test' FROM generate_series(1, 8) n;
INSERT INTO user_profiles (id, tenant_id, email, role)
SELECT u.id, pg_temp.id(substr(u.email, 2, 1)::int), u.email, ARRAY['tenant_admin'] FROM auth.users u WHERE u.email ~ '^w[1-8]@x.test$';
INSERT INTO studio_subscriptions (tenant_id, card_token_enc, card_last4) VALUES (pg_temp.id(6), '\x01', '4242');
SET session_replication_role = origin;

SELECT pg_temp.expect(give_welcome_spots() = 0, 'with no offer, nobody gets a place');
INSERT INTO platform_saved_emails (id, name, words) VALUES ('e0000000-0000-4000-8000-000000000801', 'Hello', '{"en": {"subject": "Hi", "html": "<p>Hi</p>"}}');
INSERT INTO platform_welcome_offer (signup_tag, places, free_until, email_id) VALUES ('street', 2, current_date + 40, 'e0000000-0000-4000-8000-000000000801');
SELECT pg_temp.expect(give_welcome_spots() = 0, 'off until the owner switches it on');

UPDATE platform_welcome_offer SET enabled = true;
SELECT pg_temp.expect(give_welcome_spots() = 2, 'two places, two studios');
SELECT pg_temp.expect((SELECT array_agg(tenant_id ORDER BY tenant_id) FROM platform_welcome_spots) = ARRAY[pg_temp.id(1), pg_temp.id(2)], 'the first two from the link, in order');
SELECT pg_temp.expect(give_welcome_spots() = 0, 'a second run gives no more');
SELECT pg_temp.expect((SELECT bool_and((trial_ends_at AT TIME ZONE 'Asia/Jerusalem')::date = current_date + 40 AND bookings_close_at - trial_ends_at BETWEEN interval '13 days 23 hours' AND interval '14 days 1 hour'
         AND signup_trial_ends_at IS NOT NULL AND trial_emails_sent = '{}') FROM tenants WHERE id IN (pg_temp.id(1), pg_temp.id(2))), 'free to the end of the day, and everything that follows the trial moves with it');
SELECT pg_temp.expect((SELECT bool_and(signup_trial_ends_at IS NULL) FROM tenants WHERE id IN (SELECT pg_temp.id(n) FROM generate_series(3, 8) n)), 'the others keep their trial');
SELECT pg_temp.expect((SELECT count(*) = 2 FROM audit_log WHERE entity_type = 'free_until' AND tenant_id IN (pg_temp.id(1), pg_temp.id(2))), 'written in the audit log');

UPDATE platform_welcome_offer SET places = 9;
SELECT pg_temp.expect(give_welcome_spots() = 3, 'more places: the rest from the link, but not another link, a plan, or no trial');
SELECT pg_temp.expect(NOT EXISTS (SELECT 1 FROM platform_welcome_spots WHERE tenant_id IN (pg_temp.id(5), pg_temp.id(6), pg_temp.id(7))), 'nobody else');
SELECT pg_temp.expect((SELECT signup_trial_ends_at IS NULL AND trial_ends_at > now() + interval '200 days' FROM tenants WHERE id = pg_temp.id(8)), 'a longer trial is never made shorter');
DELETE FROM platform_welcome_spots;
UPDATE platform_welcome_offer SET free_until = current_date;
SELECT pg_temp.expect(give_welcome_spots() = 0, 'nothing once the free time is over');

-- Who may see the saved emails, and who may give places.
SELECT set_config('request.jwt.claim.sub', (SELECT id::text FROM auth.users WHERE email = 'w1@x.test'), false);
SET ROLE authenticated;
DO $$ BEGIN
  BEGIN PERFORM platform_saved_emails(); RAISE EXCEPTION 'FAIL a studio read the saved emails';
  EXCEPTION WHEN insufficient_privilege THEN RAISE NOTICE 'ok  a studio cannot read the saved emails'; END;
  BEGIN PERFORM give_welcome_spots(); RAISE EXCEPTION 'FAIL a studio gave places';
  EXCEPTION WHEN insufficient_privilege THEN RAISE NOTICE 'ok  a studio cannot give places'; END;
  BEGIN PERFORM 1 FROM platform_saved_emails; RAISE EXCEPTION 'FAIL a studio read the table';
  EXCEPTION WHEN insufficient_privilege THEN RAISE NOTICE 'ok  nor read the table'; END;
END $$;
RESET ROLE;
SET session_replication_role = replica;
UPDATE user_profiles SET role = '{super_admin}' WHERE email = 'w1@x.test';
SET session_replication_role = origin;
SELECT pg_temp.expect(platform_saved_emails() -> 0 ->> 'name' = 'Hello' AND (platform_saved_emails() -> 0 -> 'welcome' ->> 'places')::int = 9, 'the owner sees them, and where the welcome stands');
