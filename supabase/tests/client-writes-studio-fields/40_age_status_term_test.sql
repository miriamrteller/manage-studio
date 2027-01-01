-- Fixture: client-portal seed, after 20_ and 30_ (30_ adds the Term season and its class e2…01).
-- A client's enrolment gets its age worked out, not left empty; a person a client adds starts active;
-- the term follows the class; an email a client typed counts only through a confirmed sign-in email;
-- the server and the app's own functions still set a person's sign-in link and status.
CREATE OR REPLACE FUNCTION pg_temp.as_user(p_who uuid, p_role text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('role', p_role, 'sub', p_who)::text, true);
  PERFORM set_config('request.jwt.claim.sub', COALESCE(p_who::text, ''), true);
  EXECUTE format('SET LOCAL ROLE %I', p_role);
END $$;

-- The app's own database function linking a sign-in, run by a client.
CREATE FUNCTION public.test_app_links(p_person uuid, p_profile uuid) RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  UPDATE people SET user_profile_id = p_profile, status = 'active' WHERE id = p_person;
$$;
GRANT EXECUTE ON FUNCTION public.test_app_links(uuid, uuid) TO authenticated;

SET session_replication_role = replica;
INSERT INTO offerings (id, tenant_id, name, offering_type, duration_mins, season_id)
VALUES ('e2000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000001', 'No term', 'appointment', 60, NULL);
UPDATE people SET date_of_birth = '2019-06-01' WHERE id = 'c0000000-0000-4000-8000-00000000000c';
SET session_replication_role = origin;

DO $$
DECLARE
  alice uuid := 'b0000000-0000-4000-8000-00000000000a';
  ari   uuid := 'b0000000-0000-4000-8000-00000000000c';
  e record;
BEGIN
  -- Age worked out from the date of birth and the term's start (2019-06-01 to 2027-01-10: 7), not the client's 30.
  PERFORM pg_temp.as_user(alice, 'authenticated');
  INSERT INTO engagements (id, tenant_id, person_id, offering_id, status, age_at_season_start)
  VALUES ('30000000-0000-4000-8000-0000000000b1', 'a0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-00000000000c',
          'e2000000-0000-4000-8000-000000000001', 'pending_payment', 30);
  -- A class with no term: no term, whatever the client sends.
  INSERT INTO engagements (id, tenant_id, person_id, offering_id, season_id, status)
  VALUES ('30000000-0000-4000-8000-0000000000b2', 'a0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-00000000000c',
          'e2000000-0000-4000-8000-000000000002', '5a000000-0000-4000-8000-000000000001', 'pending_payment');
  RESET ROLE;
  SELECT * INTO e FROM engagements WHERE id = '30000000-0000-4000-8000-0000000000b1';
  IF e.age_at_season_start IS DISTINCT FROM 7 THEN
    RAISE EXCEPTION 'FAIL a client''s enrolment age was not worked out: %', e.age_at_season_start;
  END IF;
  SELECT * INTO e FROM engagements WHERE id = '30000000-0000-4000-8000-0000000000b2';
  IF e.id IS NULL OR e.season_id IS NOT NULL THEN
    RAISE EXCEPTION 'FAIL a client chose a term for a class that has none: %', row_to_json(e);
  END IF;
  RAISE NOTICE 'ok  a client''s enrolment gets its worked-out age, and a class with no term gets none';

  -- A person a client adds starts active, whatever status they send.
  PERFORM pg_temp.as_user(alice, 'authenticated');
  INSERT INTO people (id, tenant_id, name, account_id, status)
  VALUES ('c0000000-0000-4000-8000-0000000000ad', 'a0000000-0000-4000-8000-000000000001', 'Child 4',
          'd0000000-0000-4000-8000-00000000000a', 'withdrawn');
  RESET ROLE;
  IF (SELECT status FROM people WHERE id = 'c0000000-0000-4000-8000-0000000000ad') <> 'active' THEN
    RAISE EXCEPTION 'FAIL a client added a person with a status of their own';
  END IF;
  RAISE NOTICE 'ok  a person a client adds starts active';

  -- The server and the app's own linking function still set the sign-in link and status.
  PERFORM pg_temp.as_user(NULL, 'service_role');
  UPDATE people SET user_profile_id = ari, status = 'inactive' WHERE id = 'c0000000-0000-4000-8000-0000000000ad';
  RESET ROLE;
  IF (SELECT user_profile_id FROM people WHERE id = 'c0000000-0000-4000-8000-0000000000ad') IS DISTINCT FROM ari
     OR (SELECT status FROM people WHERE id = 'c0000000-0000-4000-8000-0000000000ad') <> 'inactive' THEN
    RAISE EXCEPTION 'FAIL the server can no longer set a sign-in link or status';
  END IF;
  PERFORM pg_temp.as_user(alice, 'authenticated');
  PERFORM public.test_app_links('c0000000-0000-4000-8000-0000000000ad', alice);
  RESET ROLE;
  IF (SELECT user_profile_id FROM people WHERE id = 'c0000000-0000-4000-8000-0000000000ad') IS DISTINCT FROM alice
     OR (SELECT status FROM people WHERE id = 'c0000000-0000-4000-8000-0000000000ad') <> 'active' THEN
    RAISE EXCEPTION 'FAIL the app''s own linking function can no longer set a sign-in link or status';
  END IF;
  RAISE NOTICE 'ok  the server and the app''s own functions still set a sign-in link and status';
END $$;

-- An email a client typed, matched only through the sign-in email check: Ari's sign-in email differs
-- from the one on his studio profile, so only the auth.users check can count it.
UPDATE auth.users SET email = 'ari.new@x.test', email_confirmed_at = NULL WHERE id = 'b0000000-0000-4000-8000-00000000000c';
-- Keep his studio profile on the old email (a sync trigger copies sign-in emails across), so only the check can match.
SET session_replication_role = replica;
UPDATE user_profiles SET email = 'ari@x.test' WHERE id = 'b0000000-0000-4000-8000-00000000000c';
SET session_replication_role = origin;
DO $$
DECLARE
  alice uuid := 'b0000000-0000-4000-8000-00000000000a';
  ari_row uuid := 'c0000000-0000-4000-8000-00000000000c';
BEGIN
  PERFORM pg_temp.as_user(alice, 'authenticated');
  UPDATE people SET email = 'ari.new@x.test' WHERE id = ari_row;
  RESET ROLE;
  IF 'ari.new@x.test' = ANY(private.person_contact_emails(ari_row)) THEN
    RAISE EXCEPTION 'FAIL an unconfirmed sign-in email counts for discounts';
  END IF;
  RAISE NOTICE 'ok  an unconfirmed sign-in email doesn''t count';

  UPDATE auth.users SET email_confirmed_at = now() WHERE id = 'b0000000-0000-4000-8000-00000000000c';
  IF NOT ('ari.new@x.test' = ANY(private.person_contact_emails(ari_row))) THEN
    RAISE EXCEPTION 'FAIL a confirmed sign-in email doesn''t count through the sign-in check';
  END IF;
  RAISE NOTICE 'ok  a confirmed sign-in email counts, through the sign-in check itself';
END $$;
