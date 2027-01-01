-- Fixture: client-portal seed (see 20_). Runs after 20_, which leaves Alice's name changed.
-- An email a client types counts for discount matching only when it is their confirmed sign-in email;
-- only the code check marks a WhatsApp number verified.
GRANT INSERT, UPDATE ON public.contact_preferences TO authenticated, service_role;  -- as hosted projects have it
CREATE OR REPLACE FUNCTION pg_temp.as_user(p_who uuid, p_role text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('role', p_role, 'sub', p_who)::text, true);
  PERFORM set_config('request.jwt.claim.sub', COALESCE(p_who::text, ''), true);
  EXECUTE format('SET LOCAL ROLE %I', p_role);
END $$;
UPDATE auth.users SET email_confirmed_at = now() WHERE id = 'b0000000-0000-4000-8000-00000000000a';

DO $$
DECLARE
  alice uuid := 'b0000000-0000-4000-8000-00000000000a';
  admin uuid := 'b0000000-0000-4000-8000-00000000000e';
  me uuid := 'c0000000-0000-4000-8000-00000000000a';
BEGIN
  -- A client types another family's email: it is saved, but doesn't count for their discounts.
  PERFORM pg_temp.as_user(alice, 'authenticated');
  UPDATE people SET email = 'gift@x.test' WHERE id = me;
  RESET ROLE;
  IF (SELECT email FROM people WHERE id = me) <> 'gift@x.test' THEN RAISE EXCEPTION 'FAIL a client''s own email was not saved'; END IF;
  IF 'gift@x.test' = ANY(private.person_contact_emails(me)) THEN
    RAISE EXCEPTION 'FAIL an email a client typed counts for the studio''s discounts';
  END IF;
  RAISE NOTICE 'ok  an email a client types is saved but not matched to the studio''s discounts';

  -- They can't clear the mark themselves (a second try, straight at it).
  PERFORM pg_temp.as_user(alice, 'authenticated');
  UPDATE people SET email_typed_by_client = false WHERE id = me;
  RESET ROLE;
  IF NOT (SELECT email_typed_by_client FROM people WHERE id = me) OR 'gift@x.test' = ANY(private.person_contact_emails(me)) THEN
    RAISE EXCEPTION 'FAIL a client cleared the typed-email mark';
  END IF;
  RAISE NOTICE 'ok  a client can''t clear the mark';

  -- Their own confirmed sign-in email counts, as before.
  PERFORM pg_temp.as_user(alice, 'authenticated');
  UPDATE people SET email = 'Alice@x.test' WHERE id = me;
  RESET ROLE;
  IF NOT ('alice@x.test' = ANY(private.person_contact_emails(me))) THEN
    RAISE EXCEPTION 'FAIL a client''s confirmed sign-in email no longer counts';
  END IF;
  RAISE NOTICE 'ok  a client''s confirmed sign-in email counts';

  -- The studio's admin saves an email: it counts, as before.
  PERFORM pg_temp.as_user(admin, 'authenticated');
  UPDATE people SET email = 'gift@x.test' WHERE id = me;
  RESET ROLE;
  IF (SELECT email_typed_by_client FROM people WHERE id = me) OR NOT ('gift@x.test' = ANY(private.person_contact_emails(me))) THEN
    RAISE EXCEPTION 'FAIL an email the studio saved no longer counts';
  END IF;
  RAISE NOTICE 'ok  an email the studio saves counts as before';

  -- A child a client adds with an email: saved, marked.
  PERFORM pg_temp.as_user(alice, 'authenticated');
  INSERT INTO people (id, tenant_id, name, account_id, status, email)
  VALUES ('c0000000-0000-4000-8000-0000000000ab', 'a0000000-0000-4000-8000-000000000001', 'Child 2',
          'd0000000-0000-4000-8000-00000000000a', 'active', 'other@x.test');
  RESET ROLE;
  IF NOT (SELECT email_typed_by_client FROM people WHERE id = 'c0000000-0000-4000-8000-0000000000ab') THEN
    RAISE EXCEPTION 'FAIL a child''s email a client typed was not marked';
  END IF;
  RAISE NOTICE 'ok  a child''s email a client types is marked';
END $$;

DO $$
DECLARE
  alice uuid := 'b0000000-0000-4000-8000-00000000000a';
  me uuid := 'c0000000-0000-4000-8000-00000000000a';
  v boolean;
BEGIN
  -- A client's own row can't start as verified.
  PERFORM pg_temp.as_user(alice, 'authenticated');
  INSERT INTO contact_preferences (tenant_id, person_id, whatsapp_number, whatsapp_verified)
  VALUES ('a0000000-0000-4000-8000-000000000001', me, '+972500000001', true);
  RESET ROLE;
  IF (SELECT whatsapp_verified FROM contact_preferences WHERE person_id = me) THEN
    RAISE EXCEPTION 'FAIL a client marked their own number verified';
  END IF;

  -- The code check (server) marks it; the client changing other settings keeps it.
  PERFORM pg_temp.as_user(NULL, 'service_role');
  UPDATE contact_preferences SET whatsapp_verified = true WHERE person_id = me;
  RESET ROLE;
  PERFORM pg_temp.as_user(alice, 'authenticated');
  UPDATE contact_preferences SET whatsapp_opted_in = true WHERE person_id = me;
  RESET ROLE;
  IF NOT (SELECT whatsapp_verified FROM contact_preferences WHERE person_id = me) THEN
    RAISE EXCEPTION 'FAIL the code check''s mark was lost on another change';
  END IF;
  RAISE NOTICE 'ok  only the code check marks a number verified, and other changes keep it';

  -- Changing the number clears it; marking it by hand does nothing.
  PERFORM pg_temp.as_user(alice, 'authenticated');
  UPDATE contact_preferences SET whatsapp_number = '+972500000002' WHERE person_id = me;
  UPDATE contact_preferences SET whatsapp_verified = true WHERE person_id = me;
  RESET ROLE;
  SELECT whatsapp_verified INTO v FROM contact_preferences WHERE person_id = me;
  IF v THEN RAISE EXCEPTION 'FAIL a changed number kept, or got, a verified mark'; END IF;
  RAISE NOTICE 'ok  a changed number is no longer verified, and a client can''t mark it';
END $$;

-- A person's sign-in link and status; an enrolment's age snapshot and term.
SET session_replication_role = replica;
INSERT INTO seasons (id, tenant_id, name, start_date, end_date)
VALUES ('5a000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001', 'Term', '2027-01-10', '2027-06-30');
INSERT INTO offerings (id, tenant_id, name, offering_type, duration_mins, season_id)
VALUES ('e2000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001', 'Class', 'appointment', 60,
        '5a000000-0000-4000-8000-000000000001');
SET session_replication_role = origin;

DO $$
DECLARE
  alice uuid := 'b0000000-0000-4000-8000-00000000000a';
  admin uuid := 'b0000000-0000-4000-8000-00000000000e';
  bob   uuid := 'b0000000-0000-4000-8000-00000000000b';
  e record;
BEGIN
  -- A client can't point a sign-in at a row, nor change a status, on update or insert.
  PERFORM pg_temp.as_user(alice, 'authenticated');
  UPDATE people SET user_profile_id = bob, status = 'inactive', name = 'Ari B' WHERE id = 'c0000000-0000-4000-8000-00000000000c';
  INSERT INTO people (id, tenant_id, name, account_id, status, user_profile_id)
  VALUES ('c0000000-0000-4000-8000-0000000000ac', 'a0000000-0000-4000-8000-000000000001', 'Child 3',
          'd0000000-0000-4000-8000-00000000000a', 'active', bob);
  RESET ROLE;
  IF (SELECT user_profile_id FROM people WHERE id = 'c0000000-0000-4000-8000-00000000000c') IS DISTINCT FROM 'b0000000-0000-4000-8000-00000000000c'
     OR (SELECT status FROM people WHERE id = 'c0000000-0000-4000-8000-00000000000c') <> 'active'
     OR (SELECT name FROM people WHERE id = 'c0000000-0000-4000-8000-00000000000c') <> 'Ari B' THEN
    RAISE EXCEPTION 'FAIL a client changed a sign-in link or status, or lost their own change';
  END IF;
  IF (SELECT user_profile_id FROM people WHERE id = 'c0000000-0000-4000-8000-0000000000ac') IS NOT NULL THEN
    RAISE EXCEPTION 'FAIL a client added a person linked to someone''s sign-in';
  END IF;
  RAISE NOTICE 'ok  a client can''t set a sign-in link or a status; their own changes are kept';

  -- The studio's admin still links a sign-in and sets a status.
  PERFORM pg_temp.as_user(admin, 'authenticated');
  UPDATE people SET user_profile_id = bob, status = 'inactive' WHERE id = 'c0000000-0000-4000-8000-0000000000ac';
  RESET ROLE;
  IF (SELECT user_profile_id FROM people WHERE id = 'c0000000-0000-4000-8000-0000000000ac') IS DISTINCT FROM bob
     OR (SELECT status FROM people WHERE id = 'c0000000-0000-4000-8000-0000000000ac') <> 'inactive' THEN
    RAISE EXCEPTION 'FAIL the studio''s admin can no longer link a sign-in or set a status';
  END IF;
  RAISE NOTICE 'ok  the studio''s admin still links a sign-in and sets a status';

  -- A client's enrolment: no age snapshot of their own, and the class's own term.
  PERFORM pg_temp.as_user(alice, 'authenticated');
  INSERT INTO engagements (id, tenant_id, person_id, offering_id, season_id, status, age_at_season_start)
  VALUES ('30000000-0000-4000-8000-0000000000a1', 'a0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-00000000000a',
          'e2000000-0000-4000-8000-000000000001', gen_random_uuid(), 'pending_payment', 7);
  RESET ROLE;
  SELECT * INTO e FROM engagements WHERE id = '30000000-0000-4000-8000-0000000000a1';
  IF e.id IS NULL OR e.age_at_season_start IS NOT NULL OR e.season_id IS DISTINCT FROM '5a000000-0000-4000-8000-000000000001' THEN
    RAISE EXCEPTION 'FAIL a client''s enrolment kept their own age or term: %', row_to_json(e);
  END IF;
  RAISE NOTICE 'ok  a client''s enrolment takes the class''s term and no age of their own';

  -- The admin check answers only about the caller's own studio.
  PERFORM pg_temp.as_user(admin, 'authenticated');
  IF public.is_client_direct_write('a0000000-0000-4000-8000-000000000001') OR NOT public.is_client_direct_write('a0000000-0000-4000-8000-000000000002') THEN
    RESET ROLE;
    RAISE EXCEPTION 'FAIL the admin check answered about another studio';
  END IF;
  RESET ROLE;
  RAISE NOTICE 'ok  the admin check answers only about the caller''s own studio';
END $$;
