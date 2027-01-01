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
