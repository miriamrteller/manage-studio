-- The field of business is fixed once a studio has signed up (owner, 23 Dec 2026: "all the back
-- data will be wrong"; a different kind of business opens another account). It is chosen in the
-- set-up wizard, which sends it once when the studio is created (provision_studio /
-- create_self_serve_studio, run by the service role). A studio admin can no longer change it
-- from the app: an update of tenants.skin by the authenticated or anon role is refused. Support
-- corrects a genuine mistake through a reviewed prod task (postgres), which this trigger allows.
-- The health declaration trigger (tenants_keep_health_declaration) stays as it is.
CREATE OR REPLACE FUNCTION public.guard_tenant_field_fixed()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF NEW.skin IS DISTINCT FROM OLD.skin AND current_user IN ('authenticated', 'anon') THEN
    RAISE EXCEPTION 'field_fixed' USING ERRCODE = 'P0001',
      HINT = 'The field of business is fixed once a studio has signed up.';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.guard_tenant_field_fixed() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS tenants_field_fixed ON public.tenants;
CREATE TRIGGER tenants_field_fixed
  BEFORE UPDATE OF skin ON public.tenants
  FOR EACH ROW EXECUTE FUNCTION public.guard_tenant_field_fixed();
