-- get_my_profile() returns the signed-in person's name (20261226233000_profile_carries_name.sql).
-- Bug 26 Dec 2026: a signed-in client's name was never pre-filled on the booking page.
-- Builds on client-portal/10_seed.sql: dance parent Dina (…0d) has a people row linked to her login.
\set ON_ERROR_STOP 1
\pset tuples_only on
\o /dev/null

CREATE OR REPLACE FUNCTION pg_temp.expect(label TEXT, actual TEXT, expected TEXT) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  IF actual IS DISTINCT FROM expected THEN
    RAISE EXCEPTION 'FAIL %: expected [%], got [%]', label, expected, actual;
  END IF;
  RAISE NOTICE 'ok  %', label;
END $$;

CREATE OR REPLACE FUNCTION pg_temp.q(uid UUID, sql TEXT) RETURNS TEXT
LANGUAGE plpgsql AS $$
DECLARE v TEXT;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', uid::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  EXECUTE sql INTO v;
  EXECUTE 'RESET ROLE';
  RETURN v;
END $$;

\set dina '''b0000000-0000-4000-8000-00000000000d'''
\set D '''a0000000-0000-4000-8000-000000000002'''

BEGIN;
SELECT pg_temp.expect('a client sees their own name on the profile',
  pg_temp.q(:dina, 'SELECT full_name FROM get_my_profile()'), 'Dina');
SELECT pg_temp.expect('the profile still has the same row (email, roles)',
  pg_temp.q(:dina, 'SELECT email || '' '' || array_to_string(role, '','') FROM get_my_profile()'),
  'dina@x.test account_holder');

-- A login linked only through user_profiles.person_id.
INSERT INTO auth.users (id, email, created_at) VALUES ('b0000000-0000-4000-8000-0000000000e1', 'e1@x.test', now());
INSERT INTO people (id, tenant_id, name, email) VALUES ('c0000000-0000-4000-8000-0000000000e1', :D, '  Eli Person  ', 'e1@x.test');
INSERT INTO user_profiles (id, tenant_id, role, email, person_id)
  VALUES ('b0000000-0000-4000-8000-0000000000e1', :D, '{account_holder}', 'e1@x.test', 'c0000000-0000-4000-8000-0000000000e1');
SELECT pg_temp.expect('linked through person_id, trimmed',
  pg_temp.q('b0000000-0000-4000-8000-0000000000e1', 'SELECT full_name FROM get_my_profile()'), 'Eli Person');

-- A login with no person anywhere: NULL, never an error.
INSERT INTO auth.users (id, email, created_at) VALUES ('b0000000-0000-4000-8000-0000000000e2', 'e2@x.test', now());
INSERT INTO user_profiles (id, tenant_id, role, email) VALUES ('b0000000-0000-4000-8000-0000000000e2', :D, '{account_holder}', 'e2@x.test');
SELECT pg_temp.expect('no person: no name, still one row',
  pg_temp.q('b0000000-0000-4000-8000-0000000000e2', 'SELECT coalesce(full_name, ''<null>'') FROM get_my_profile()'), '<null>');

-- Another studio's person is never used.
UPDATE user_profiles SET person_id = (SELECT id FROM people WHERE tenant_id <> :D LIMIT 1)
  WHERE id = 'b0000000-0000-4000-8000-0000000000e2';
SELECT pg_temp.expect('another studio''s person is not read',
  pg_temp.q('b0000000-0000-4000-8000-0000000000e2', 'SELECT coalesce(full_name, ''<null>'') FROM get_my_profile()'), '<null>');
ROLLBACK;
