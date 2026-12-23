-- Owner, 23 Dec 2026: the field of business is fixed once a studio has signed up. A studio admin
-- (the authenticated role, as the app calls it) can't change tenants.skin; support (a reviewed
-- prod task, postgres) still can. Fixture: client-portal seed, studio …01 (admin …0e).
DO $$
DECLARE
  studio UUID := 'a0000000-0000-4000-8000-000000000001';
  admin  UUID := 'b0000000-0000-4000-8000-00000000000e';
  refused BOOLEAN := false;
  before_skin TEXT;
BEGIN
  UPDATE tenants SET skin = 'dance-studio' WHERE id = studio;
  SELECT skin INTO before_skin FROM tenants WHERE id = studio;

  PERFORM set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'sub', admin)::text, true);
  PERFORM set_config('request.jwt.claim.sub', admin::text, true);
  SET LOCAL ROLE authenticated;
  BEGIN
    UPDATE tenants SET skin = 'generic' WHERE id = studio;
  EXCEPTION WHEN raise_exception THEN
    refused := SQLERRM = 'field_fixed';
  END;
  -- Other details of the studio still save.
  UPDATE tenants SET name = name WHERE id = studio;
  RESET ROLE;
  IF NOT refused THEN RAISE EXCEPTION 'FAIL a studio admin changed the field'; END IF;
  IF (SELECT skin FROM tenants WHERE id = studio) IS DISTINCT FROM before_skin THEN RAISE EXCEPTION 'FAIL field moved'; END IF;
  RAISE NOTICE 'ok  a studio admin can''t change the field after sign-up';

  UPDATE tenants SET skin = 'generic' WHERE id = studio;
  IF (SELECT skin FROM tenants WHERE id = studio) IS DISTINCT FROM 'generic' THEN RAISE EXCEPTION 'FAIL support could not correct it'; END IF;
  RAISE NOTICE 'ok  support can still correct a mistake';
END $$;
