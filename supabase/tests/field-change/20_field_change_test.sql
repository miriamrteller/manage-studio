-- Bug: changing the field of business (tenants.skin) switched the health declaration on or
-- off for a studio that never set it (NULL = follow the field). Changing the field now keeps
-- the studio's current choice, whichever way it moves. Fixture: client-portal seed, studio
-- …01 (admin …0e).
DO $$
DECLARE
  studio UUID := 'a0000000-0000-4000-8000-000000000001';
  admin  UUID := 'b0000000-0000-4000-8000-00000000000e';
  v BOOLEAN;
BEGIN
  -- A dance studio that never set it asks for health declarations (its field's default).
  UPDATE tenants SET skin = 'dance-studio' WHERE id = studio;
  UPDATE tenants SET health_declaration = NULL WHERE id = studio;
  IF (SELECT health_declaration FROM tenants WHERE id = studio) IS NOT NULL THEN
    RAISE EXCEPTION 'FAIL fixture';
  END IF;

  -- Dance to another field, by the studio admin as Settings does it: still asks.
  PERFORM set_config('request.jwt.claims', '{"role":"authenticated"}', false);
  PERFORM set_config('request.jwt.claim.sub', admin::text, false);
  SET LOCAL ROLE authenticated;
  UPDATE tenants SET skin = 'generic' WHERE id = studio;
  RESET ROLE;
  SELECT health_declaration INTO v FROM tenants WHERE id = studio;
  IF v IS DISTINCT FROM true THEN RAISE EXCEPTION 'FAIL dance -> generic lost the health declaration (%)', v; END IF;
  RAISE NOTICE 'ok  dance to another field keeps asking for a health declaration';

  -- And back to dance: still asks (now the studio's own saved choice).
  UPDATE tenants SET skin = 'dance-studio' WHERE id = studio;
  IF (SELECT health_declaration FROM tenants WHERE id = studio) IS DISTINCT FROM true THEN RAISE EXCEPTION 'FAIL back to dance'; END IF;
  RAISE NOTICE 'ok  and back to dance: unchanged';

  -- The other way: a field without one, moving to dance, does not start asking.
  UPDATE tenants SET skin = 'generic' WHERE id = studio;
  UPDATE tenants SET health_declaration = NULL WHERE id = studio;
  UPDATE tenants SET skin = 'dance-studio' WHERE id = studio;
  IF (SELECT health_declaration FROM tenants WHERE id = studio) IS DISTINCT FROM false THEN RAISE EXCEPTION 'FAIL generic -> dance started asking'; END IF;
  UPDATE tenants SET skin = 'generic' WHERE id = studio;
  IF (SELECT health_declaration FROM tenants WHERE id = studio) IS DISTINCT FROM false THEN RAISE EXCEPTION 'FAIL and back'; END IF;
  RAISE NOTICE 'ok  another field to dance and back never starts asking';

  -- A choice the studio made itself is never touched.
  UPDATE tenants SET skin = 'dance-studio' WHERE id = studio;
  UPDATE tenants SET health_declaration = NULL WHERE id = studio;
  UPDATE tenants SET health_declaration = false WHERE id = studio;
  UPDATE tenants SET skin = 'generic' WHERE id = studio;
  IF (SELECT health_declaration FROM tenants WHERE id = studio) IS DISTINCT FROM false THEN RAISE EXCEPTION 'FAIL own choice changed'; END IF;
  RAISE NOTICE 'ok  the studio''s own choice stays';
END $$;
