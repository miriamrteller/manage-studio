-- Separate logins for every studio, step 1 (docs/plans/SEPARATE-STUDIO-LOGINS.md).
-- A login's real email is user_profiles.email. Auth's email will become a private studio
-- login key (private.studio_login_key), so nothing may read a login's email from auth.users.
-- Today the two are equal for every login, so nothing changes for anyone.

-- The key: same rule as packages/shared/src/studioLogin.ts (studio-login-key.test.ts).
CREATE OR REPLACE FUNCTION private.studio_login_key(p_tenant_id uuid, p_email text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path TO ''
AS $$
  SELECT 's-' || left(encode(sha256(convert_to(lower(p_tenant_id::text) || ':' || lower(btrim(p_email)), 'UTF8')), 'hex'), 48)
         || '@login.opalswift.com'
$$;
REVOKE ALL ON FUNCTION private.studio_login_key(uuid, text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.is_studio_login_key(p_email text)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path TO ''
AS $$
  SELECT coalesce(lower(btrim(p_email)) ~ '^s-[0-9a-f]{48}@login\.opalswift\.com$', false)
$$;
REVOKE ALL ON FUNCTION private.is_studio_login_key(text) FROM PUBLIC, anon, authenticated;

-- A new login's profile gets the real email: the Auth email, or for a studio login key the
-- email the login was made for (raw_user_meta_data.email).
CREATE OR REPLACE FUNCTION public.handle_new_user()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant_id    UUID;
  v_subdomain    TEXT;
  v_email        TEXT;
  v_preset       TEXT;
  v_default_role TEXT[];
BEGIN
  v_subdomain := NULLIF(trim(NEW.raw_user_meta_data ->> 'subdomain'), '');
  v_email     := CASE WHEN private.is_studio_login_key(NEW.email)
                      THEN NULLIF(lower(btrim(NEW.raw_user_meta_data ->> 'email')), '')
                      ELSE NEW.email END;

  IF v_subdomain IS NULL THEN
    -- The platform host (no studio): only the platform owner may have an account here.
    IF is_platform_owner_email(v_email) AND NOT private.is_studio_login_key(NEW.email) THEN
      INSERT INTO public.user_profiles (id, tenant_id, role, email, created_at, updated_at)
      VALUES (NEW.id, NULL, ARRAY['super_admin'], v_email, NOW(), NOW())
      ON CONFLICT (id) DO UPDATE SET
        email      = EXCLUDED.email,
        updated_at = NOW();
      RETURN NEW;
    END IF;
    -- Anyone else: no profile, so no studio and no access until a studio is
    -- provisioned for them (provision_tenant) or they sign up through a studio.
    RETURN NEW;
  END IF;

  SELECT id, business_preset INTO v_tenant_id, v_preset FROM tenants WHERE subdomain = v_subdomain LIMIT 1;

  IF v_tenant_id IS NULL THEN
    RAISE EXCEPTION 'Tenant not found for subdomain: %. User ID: %', v_subdomain, NEW.id;
  END IF;

  -- A studio login key must be this studio's key for this email.
  IF private.is_studio_login_key(NEW.email)
     AND (v_email IS NULL OR lower(NEW.email) <> private.studio_login_key(v_tenant_id, v_email)) THEN
    RAISE EXCEPTION 'studio_login_key_mismatch';
  END IF;

  v_default_role := CASE COALESCE(v_preset, 'programs')
    WHEN 'catalog'  THEN ARRAY['customer']::TEXT[]
    WHEN 'services' THEN ARRAY['client']::TEXT[]
    ELSE ARRAY['account_holder']::TEXT[]
  END;

  INSERT INTO public.user_profiles (id, tenant_id, role, email, created_at, updated_at)
  VALUES (NEW.id, v_tenant_id, v_default_role, v_email, NOW(), NOW())
  ON CONFLICT (id) DO UPDATE SET
    email      = EXCLUDED.email,
    updated_at = NOW();

  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE 'Error creating user_profiles for auth.users.id=%: %', NEW.id, SQLERRM;
  RAISE;
END;
$function$;

-- When Auth's email changes to a studio login key (a login moving to the key form, or a key
-- change after "Change my login email"), the profile keeps the real email: a key is never
-- copied onto a profile or a studio's contact email.
CREATE OR REPLACE FUNCTION public.sync_profile_email_from_auth()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_profile user_profiles%ROWTYPE;
  v_found   BOOLEAN;
BEGIN
  IF private.is_studio_login_key(NEW.email) THEN
    RETURN NEW;
  END IF;

  SELECT * INTO v_profile FROM user_profiles WHERE id = NEW.id;
  v_found := FOUND;

  -- Platform-owner addresses belong to the platform owner only.
  IF is_platform_owner_email(NEW.email)
     AND NOT (v_found AND 'super_admin' = ANY(v_profile.role)) THEN
    RAISE EXCEPTION 'login_email_reserved' USING ERRCODE = 'check_violation';
  END IF;

  UPDATE user_profiles
  SET email = NEW.email, updated_at = now()
  WHERE id = NEW.id AND email IS DISTINCT FROM NEW.email;

  -- A studio admin's business email follows the login while they match.
  IF v_found
     AND v_profile.tenant_id IS NOT NULL
     AND 'tenant_admin' = ANY(v_profile.role) THEN
    UPDATE tenants
    SET contact_email = NEW.email, updated_at = now()
    WHERE id = v_profile.tenant_id
      AND contact_email IS DISTINCT FROM NEW.email
      AND (lower(btrim(coalesce(contact_email, ''))) = lower(btrim(coalesce(OLD.email, '')))
           OR coalesce(NEW.raw_user_meta_data ->> 'business_email_follow', 'false') = 'true');
  END IF;

  RETURN NEW;
END;
$function$;

-- Pending waiver: only the caller's own studio, matched on the login's real email.
CREATE OR REPLACE FUNCTION public.get_pending_waiver_engagement(p_engagement_id uuid)
 RETURNS TABLE(person_id uuid, offering_id uuid, current_status text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_email  TEXT;
  v_tenant UUID;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN;
  END IF;
  SELECT lower(btrim(up.email)), up.tenant_id INTO v_email, v_tenant
    FROM user_profiles up WHERE up.id = auth.uid();
  IF v_tenant IS NULL THEN
    RETURN;
  END IF;

  RETURN QUERY
    SELECT
      e.person_id,
      e.offering_id,
      e.status::TEXT AS current_status
    FROM engagements e
    JOIN people p ON p.id = e.person_id
    WHERE e.id = p_engagement_id
      AND e.tenant_id = v_tenant
      AND p.tenant_id = v_tenant
      AND (
        (v_email IS NOT NULL AND p.email IS NOT NULL AND lower(trim(p.email)) = v_email)
        OR
        EXISTS (
          SELECT 1
          FROM account_members am
          JOIN people guardian ON guardian.id = am.person_id
          WHERE p.account_id IS NOT NULL
            AND am.account_id = p.account_id
            AND am.role = 'account_holder'
            AND v_email IS NOT NULL
            AND guardian.email IS NOT NULL
            AND lower(trim(guardian.email)) = v_email
        )
        OR
        EXISTS (
          SELECT 1
          FROM account_members am
          WHERE p.account_id IS NOT NULL
            AND am.account_id = p.account_id
            AND am.user_profile_id = auth.uid()
        )
      );
END;
$function$;

-- The login's real email for the guardian check.
CREATE OR REPLACE FUNCTION public.link_auth_user_to_guardian_for_engagement(p_engagement_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_uid            UUID := auth.uid();
  v_auth_email     TEXT;
  v_guardian_id    UUID;
  v_guardian_email TEXT;
  v_account_id     UUID;
  v_is_admin       BOOLEAN;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  IF p_engagement_id IS NULL THEN
    RAISE EXCEPTION 'p_engagement_id is required';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM engagements
    WHERE id = p_engagement_id
      AND tenant_id = get_my_tenant_id()
      AND status IN ('pending_payment', 'active', 'admin_review', 'pending_offer', 'pending_waiver')
  ) THEN
    RAISE EXCEPTION 'No eligible engagement found';
  END IF;

  SELECT email INTO v_auth_email FROM user_profiles WHERE id = v_uid;

  SELECT EXISTS (
    SELECT 1 FROM user_profiles
    WHERE id = v_uid
      AND tenant_id = get_my_tenant_id()
      AND 'tenant_admin' = ANY(role)
  ) INTO v_is_admin;

  SELECT guardian_person_id, guardian_email, account_id
  INTO v_guardian_id, v_guardian_email, v_account_id
  FROM resolve_engagement_guardian(p_engagement_id);

  IF v_guardian_id IS NULL THEN
    RAISE EXCEPTION 'Guardian not found for this engagement';
  END IF;

  IF v_guardian_email IS NULL OR trim(v_guardian_email) = '' THEN
    RAISE EXCEPTION 'Guardian email is required for portal access';
  END IF;

  IF lower(trim(coalesce(v_auth_email, ''))) <> lower(trim(v_guardian_email)) THEN
    RAISE EXCEPTION 'Sign in with the guardian email on file (%).', v_guardian_email;
  END IF;

  IF v_is_admin THEN
    RAISE EXCEPTION 'Admin accounts cannot be linked as guardians via this enrolment';
  END IF;

  UPDATE account_members
  SET user_profile_id = v_uid
  WHERE account_id = v_account_id
    AND person_id = v_guardian_id
    AND role = 'account_holder'
    AND (user_profile_id IS NULL OR user_profile_id = v_uid);

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Could not link guardian membership';
  END IF;
END;
$function$;

-- The login's real email (profile); confirmation stays Auth's.
CREATE OR REPLACE FUNCTION public.link_my_guardian_accounts()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_uid       UUID := auth.uid();
  v_tenant_id UUID;
  v_email     TEXT;
  v_confirmed TIMESTAMPTZ;
  v_row       RECORD;
  v_linked    INTEGER := 0;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT tenant_id, lower(btrim(email)) INTO v_tenant_id, v_email FROM user_profiles WHERE id = v_uid;
  IF v_tenant_id IS NULL THEN
    RETURN 0;
  END IF;

  SELECT email_confirmed_at INTO v_confirmed FROM auth.users WHERE id = v_uid;

  IF v_confirmed IS NULL OR v_email IS NULL OR v_email = '' THEN
    RETURN 0;
  END IF;

  FOR v_row IN
    WITH linked AS (
      UPDATE account_members am
      SET user_profile_id = v_uid
      FROM people p
      WHERE p.id = am.person_id
        AND p.tenant_id = v_tenant_id
        AND am.tenant_id = v_tenant_id
        AND am.user_profile_id IS NULL
        AND am.role IN ('account_holder', 'member')
        AND lower(btrim(p.email)) = v_email
      RETURNING am.id
    )
    SELECT id FROM linked
  LOOP
    INSERT INTO audit_log (tenant_id, actor_id, actor_email, action, entity_type, entity_id, after_state)
    VALUES (
      v_tenant_id,
      v_uid,
      v_email,
      'UPDATE',
      'account_members',
      v_row.id,
      jsonb_build_object('linked_by', 'link_my_guardian_accounts', 'user_profile_id', v_uid)
    );
    v_linked := v_linked + 1;
  END LOOP;

  RETURN v_linked;
END;
$function$;

CREATE OR REPLACE FUNCTION public.link_my_teacher_login()
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_uid    UUID := auth.uid();
  v_tenant UUID;
  v_email  TEXT;
BEGIN
  IF v_uid IS NULL THEN RETURN false; END IF;
  SELECT tenant_id, lower(btrim(email)) INTO v_tenant, v_email FROM user_profiles WHERE id = v_uid;
  IF v_tenant IS NULL THEN RETURN false; END IF;

  IF NOT EXISTS (SELECT 1 FROM auth.users WHERE id = v_uid AND email_confirmed_at IS NOT NULL) THEN
    v_email := NULL;
  END IF;

  IF v_email IS NOT NULL AND v_email <> '' THEN
    PERFORM set_config('app.teacher_link', 'on', true);
    UPDATE staff SET user_profile_id = v_uid, updated_at = now()
     WHERE tenant_id = v_tenant
       AND user_profile_id IS NULL
       AND lower(email) = v_email;
    PERFORM set_config('app.teacher_link', '', true);
  END IF;

  PERFORM private.sync_teacher_role(v_uid);
  RETURN EXISTS (SELECT 1 FROM staff WHERE user_profile_id = v_uid AND tenant_id = v_tenant);
END;
$function$;
