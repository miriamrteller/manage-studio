-- Change web address later (owner, 23 Dec 2026: every choice in onboarding can also be changed
-- later). A studio admin changes yourstudio.opalswift.com in Settings; the old address keeps
-- forwarding to the new one, so posters, QR codes, old emails, lead email addresses and website
-- forms keep working. An old address is never given to another studio.

CREATE TABLE IF NOT EXISTS tenant_previous_subdomains (
  subdomain  TEXT PRIMARY KEY,
  tenant_id  UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  moved_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
COMMENT ON TABLE tenant_previous_subdomains IS
  'Web addresses a studio used before. They forward to the studio''s current address and are never given to another studio.';
CREATE INDEX IF NOT EXISTS idx_tenant_previous_subdomains_tenant ON tenant_previous_subdomains (tenant_id);
ALTER TABLE tenant_previous_subdomains ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON tenant_previous_subdomains FROM PUBLIC, anon, authenticated;
GRANT ALL ON tenant_previous_subdomains TO service_role;

-- A studio changes its own address once (owner, 23 Dec 2026: every change ties up a second
-- name for good). After that the studio emails OpalSwift, which can allow one more by
-- clearing subdomain_changed_at. Going back to the old address counts as the change.
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS subdomain_changed_at TIMESTAMPTZ;
COMMENT ON COLUMN tenants.subdomain_changed_at IS
  'When the studio changed its own web address. While set, change_my_subdomain refuses another change.';
GRANT SELECT (subdomain_changed_at) ON TABLE tenants TO authenticated;

-- The web address changes only through change_my_subdomain() (which keeps the old one). A
-- studio admin's direct UPDATE of it is refused; service_role and migrations are not restricted.
CREATE OR REPLACE FUNCTION guard_tenant_subdomain()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF current_user IN ('authenticated', 'anon') AND NEW.subdomain IS DISTINCT FROM OLD.subdomain THEN
    RAISE EXCEPTION 'subdomain_use_setter'
      USING ERRCODE = 'insufficient_privilege',
            HINT = 'Change the web address with change_my_subdomain().';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS tenants_guard_subdomain ON tenants;
CREATE TRIGGER tenants_guard_subdomain
  BEFORE UPDATE OF subdomain ON tenants
  FOR EACH ROW EXECUTE FUNCTION guard_tenant_subdomain();

-- An old address is taken too (copied from 20260608002400, plus the previous-address check).
CREATE OR REPLACE FUNCTION check_subdomain_available(p_subdomain TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
DECLARE
  v_subdomain TEXT;
BEGIN
  -- This gate exists to stop ANONYMOUS subdomain enumeration over PostgREST.
  -- Callers allowed:
  --   • authenticated users        — auth.uid() is set (signup wizard)
  --   • service_role               — server-side provisioning, no JWT; PostgREST
  --                                  SET ROLEs, and SECURITY DEFINER leaves the
  --                                  `role` GUC intact so this still reads true
  --   • superusers                 — psql / the Supabase SQL editor. Gating them is
  --                                  pointless: they can read `tenants` directly.
  --
  -- session_user (not current_user) is the discriminator — SECURITY DEFINER rewrites
  -- current_user to the owner, so it would always look like postgres here.
  IF auth.uid() IS NULL
     AND current_setting('role', true) IS DISTINCT FROM 'service_role'
     AND NOT EXISTS (
       SELECT 1 FROM pg_user WHERE usename = session_user AND usesuper
     )
  THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  v_subdomain := lower(trim(p_subdomain));

  IF v_subdomain IS NULL OR v_subdomain = '' THEN
    RETURN FALSE;
  END IF;

  IF v_subdomain !~ '^[a-z0-9]([a-z0-9-]*[a-z0-9])?$' THEN
    RETURN FALSE;
  END IF;

  IF is_reserved_subdomain(v_subdomain) THEN
    RETURN FALSE;
  END IF;

  RETURN NOT EXISTS (SELECT 1 FROM tenants t WHERE t.subdomain = v_subdomain)
     AND NOT EXISTS (SELECT 1 FROM tenant_previous_subdomains p WHERE p.subdomain = v_subdomain);
END;
$$;
GRANT EXECUTE ON FUNCTION check_subdomain_available(TEXT) TO authenticated, service_role;

-- A new studio can't take an old address either (the unique index only covers current ones).
CREATE OR REPLACE FUNCTION guard_tenant_subdomain_not_previous()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM tenant_previous_subdomains p
    WHERE p.subdomain = NEW.subdomain AND p.tenant_id IS DISTINCT FROM NEW.id
  ) THEN
    RAISE EXCEPTION 'subdomain_unavailable' USING ERRCODE = 'unique_violation';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS tenants_guard_subdomain_not_previous ON tenants;
CREATE TRIGGER tenants_guard_subdomain_not_previous
  BEFORE INSERT OR UPDATE OF subdomain ON tenants
  FOR EACH ROW EXECUTE FUNCTION guard_tenant_subdomain_not_previous();

-- Change web address: a studio admin, for their own studio, once. Returns the new address.
-- The old one is kept and forwards. Going back to the studio's own old address is allowed, and
-- counts as the one change. To allow another, support clears tenants.subdomain_changed_at
-- (a reviewed prod-task).
CREATE OR REPLACE FUNCTION change_my_subdomain(p_subdomain TEXT)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tenant UUID := get_my_tenant_id();
  v_new    TEXT := lower(btrim(coalesce(p_subdomain, '')));
  v_old    TEXT;
  v_used   TIMESTAMPTZ;
BEGIN
  IF auth.uid() IS NULL OR v_tenant IS NULL OR NOT EXISTS (
    SELECT 1 FROM user_profiles WHERE id = auth.uid() AND tenant_id = v_tenant AND 'tenant_admin' = ANY(role)
  ) THEN
    RAISE EXCEPTION 'Not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF v_new !~ '^[a-z0-9]([a-z0-9-]*[a-z0-9])?$' THEN
    RAISE EXCEPTION 'subdomain_invalid';
  END IF;

  SELECT subdomain, subdomain_changed_at INTO v_old, v_used FROM tenants WHERE id = v_tenant FOR UPDATE;
  IF v_old = v_new THEN
    RETURN v_new;
  END IF;
  IF v_used IS NOT NULL THEN
    RAISE EXCEPTION 'subdomain_change_used' USING ERRCODE = 'check_violation';
  END IF;
  IF is_reserved_subdomain(v_new)
     OR EXISTS (SELECT 1 FROM tenants WHERE subdomain = v_new)
     OR EXISTS (SELECT 1 FROM tenant_previous_subdomains WHERE subdomain = v_new AND tenant_id <> v_tenant) THEN
    RAISE EXCEPTION 'subdomain_unavailable';
  END IF;

  DELETE FROM tenant_previous_subdomains WHERE subdomain = v_new AND tenant_id = v_tenant;
  INSERT INTO tenant_previous_subdomains (subdomain, tenant_id) VALUES (v_old, v_tenant)
    ON CONFLICT (subdomain) DO NOTHING;
  UPDATE tenants SET subdomain = v_new, subdomain_changed_at = now() WHERE id = v_tenant;

  INSERT INTO audit_log (tenant_id, actor_id, action, entity_type, entity_id, before_state, after_state)
  VALUES (v_tenant, auth.uid(), 'UPDATE', 'web_address', v_tenant,
          jsonb_build_object('subdomain', v_old), jsonb_build_object('subdomain', v_new));
  RETURN v_new;
END;
$$;
REVOKE ALL ON FUNCTION change_my_subdomain(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION change_my_subdomain(TEXT) TO authenticated;

-- Where an old address forwards to: the studio's current address, or null. Public, because
-- anyone opening an old link must be forwarded; it only answers for addresses that moved.
CREATE OR REPLACE FUNCTION current_subdomain_for(p_subdomain TEXT)
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT t.subdomain
    FROM tenant_previous_subdomains p
    JOIN tenants t ON t.id = p.tenant_id
   WHERE p.subdomain = lower(btrim(p_subdomain))
   LIMIT 1;
$$;
REVOKE ALL ON FUNCTION current_subdomain_for(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION current_subdomain_for(TEXT) TO anon, authenticated, service_role;
