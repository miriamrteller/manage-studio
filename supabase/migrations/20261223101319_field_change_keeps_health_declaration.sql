-- Changing the field of business later (Settings > Business) keeps whether clients sign a
-- health declaration. A studio that never set it follows its field (NULL), so changing the
-- field used to switch the health declaration on or off without the studio noticing (a dance
-- studio's new clients would stop being asked for one). Now the studio's current choice is
-- saved when the field changes; it can still be changed in Settings, as before.

CREATE OR REPLACE FUNCTION keep_health_declaration_on_skin_change()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.skin IS DISTINCT FROM OLD.skin AND NEW.health_declaration IS NULL AND OLD.health_declaration IS NULL THEN
    -- The old field's default, as get_tenant_legal_profile and the app read it.
    NEW.health_declaration := coalesce(
      (SELECT CASE jsonb_typeof(v.default_switches->'health_declaration')
                WHEN 'boolean' THEN (v.default_switches->>'health_declaration')::boolean
              END
         FROM verticals v WHERE v.id = OLD.skin),
      OLD.skin = 'dance-studio');
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION keep_health_declaration_on_skin_change() FROM PUBLIC, anon, authenticated;

-- Named to run after tenants_guard_business_profile (triggers run in name order), so the
-- guard sees only the studio's own change of field.
DROP TRIGGER IF EXISTS tenants_keep_health_declaration ON tenants;
CREATE TRIGGER tenants_keep_health_declaration
  BEFORE UPDATE OF skin ON tenants
  FOR EACH ROW EXECUTE FUNCTION keep_health_declaration_on_skin_change();
