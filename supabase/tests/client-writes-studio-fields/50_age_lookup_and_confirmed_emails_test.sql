-- Fixture: client-portal seed, after 20_-40_ (40_ gives Ari a birth date and his own sign-in email).
-- The age lookup answers only about the caller's own studio; a member's sign-in email counts only when
-- confirmed; a child born after the term starts gets no age.
CREATE OR REPLACE FUNCTION pg_temp.as_user(p_who uuid, p_role text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('role', p_role, 'sub', p_who)::text, true);
  PERFORM set_config('request.jwt.claim.sub', COALESCE(p_who::text, ''), true);
  EXECUTE format('SET LOCAL ROLE %I', p_role);
END $$;

SET session_replication_role = replica;
UPDATE people SET date_of_birth = '2015-03-01' WHERE id = 'c0000000-0000-4000-8000-00000000000d';  -- Dina, the other studio
INSERT INTO seasons (id, tenant_id, name, start_date, end_date)
VALUES ('5a000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000002', 'Dance term', '2027-01-10', '2027-06-30');
INSERT INTO offerings (id, tenant_id, name, offering_type, duration_mins, season_id)
VALUES ('e2000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-000000000002', 'Dance', 'appointment', 60,
        '5a000000-0000-4000-8000-000000000002');
INSERT INTO people (id, tenant_id, name, account_id, date_of_birth)
VALUES ('c0000000-0000-4000-8000-0000000000ae', 'a0000000-0000-4000-8000-000000000001', 'Baby',
        'd0000000-0000-4000-8000-00000000000a', '2027-03-01');
SET session_replication_role = origin;

DO $$
DECLARE
  alice uuid := 'b0000000-0000-4000-8000-00000000000a';
  v int;
  e record;
BEGIN
  PERFORM pg_temp.as_user(alice, 'authenticated');
  -- Own studio: answered, as before (Ari, born 2019-06-01, term from 2027-01-10).
  IF public.engagement_age_at_season_start('c0000000-0000-4000-8000-00000000000c', 'e2000000-0000-4000-8000-000000000001') IS DISTINCT FROM 7 THEN
    RESET ROLE; RAISE EXCEPTION 'FAIL the age lookup no longer answers about the caller''s own studio';
  END IF;
  -- Another studio's person and class: no answer.
  v := public.engagement_age_at_season_start('c0000000-0000-4000-8000-00000000000d', 'e2000000-0000-4000-8000-000000000003');
  IF v IS NOT NULL THEN RESET ROLE; RAISE EXCEPTION 'FAIL the age lookup answered about another studio: %', v; END IF;
  -- Another studio's person against the caller's own class: no answer either.
  v := public.engagement_age_at_season_start('c0000000-0000-4000-8000-00000000000d', 'e2000000-0000-4000-8000-000000000001');
  RESET ROLE;
  IF v IS NOT NULL THEN RAISE EXCEPTION 'FAIL the age lookup answered about another studio''s person: %', v; END IF;
  -- The server (no sign-in) is unchanged.
  PERFORM pg_temp.as_user(NULL, 'service_role');
  v := public.engagement_age_at_season_start('c0000000-0000-4000-8000-00000000000d', 'e2000000-0000-4000-8000-000000000003');
  RESET ROLE;
  IF v IS DISTINCT FROM 11 THEN RAISE EXCEPTION 'FAIL the server no longer gets the age: %', v; END IF;
  RAISE NOTICE 'ok  the age lookup answers only about the caller''s own studio; the server is unchanged';

  -- A child born after the term starts: enrolled, with no age.
  PERFORM pg_temp.as_user(alice, 'authenticated');
  INSERT INTO engagements (id, tenant_id, person_id, offering_id, status, age_at_season_start)
  VALUES ('30000000-0000-4000-8000-0000000000c1', 'a0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-0000000000ae',
          'e2000000-0000-4000-8000-000000000001', 'pending_payment', 3);
  RESET ROLE;
  SELECT * INTO e FROM engagements WHERE id = '30000000-0000-4000-8000-0000000000c1';
  IF e.id IS NULL OR e.age_at_season_start IS NOT NULL THEN
    RAISE EXCEPTION 'FAIL a child born after the term starts got an age: %', row_to_json(e);
  END IF;
  RAISE NOTICE 'ok  a child born after the term starts is enrolled with no age';
END $$;

-- A member's sign-in email on their studio profile counts only when confirmed.
SET session_replication_role = replica;
UPDATE user_profiles SET email = 'ari.profile@x.test' WHERE id = 'b0000000-0000-4000-8000-00000000000c';
SET session_replication_role = origin;
UPDATE auth.users SET email_confirmed_at = NULL WHERE id = 'b0000000-0000-4000-8000-00000000000c';
DO $$
BEGIN
  IF 'ari.profile@x.test' = ANY(private.person_contact_emails('c0000000-0000-4000-8000-00000000000a')) THEN
    RAISE EXCEPTION 'FAIL an unconfirmed member''s sign-in email counts for discounts';
  END IF;
  UPDATE auth.users SET email_confirmed_at = now() WHERE id = 'b0000000-0000-4000-8000-00000000000c';
  IF NOT ('ari.profile@x.test' = ANY(private.person_contact_emails('c0000000-0000-4000-8000-00000000000a'))) THEN
    RAISE EXCEPTION 'FAIL a confirmed member''s sign-in email no longer counts';
  END IF;
  RAISE NOTICE 'ok  a member''s sign-in email counts only when confirmed';
END $$;
