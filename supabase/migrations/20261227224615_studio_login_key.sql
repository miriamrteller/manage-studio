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
-- A studio made with separate logins: every login there is under the studio's own key. Set
-- only by create_self_serve_studio for a sign-up under the sign-up key (dev site until it
-- goes live). Every studio before it keeps plain-email logins, exactly as now.
ALTER TABLE public.tenants ADD COLUMN IF NOT EXISTS separate_logins BOOLEAN NOT NULL DEFAULT false;
GRANT SELECT (separate_logins) ON TABLE public.tenants TO authenticated;

CREATE OR REPLACE FUNCTION public.handle_new_user()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant_id    UUID;
  v_separate     BOOLEAN;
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

  SELECT id, business_preset, separate_logins INTO v_tenant_id, v_preset, v_separate FROM tenants WHERE subdomain = v_subdomain LIMIT 1;

  IF v_tenant_id IS NULL THEN
    RAISE EXCEPTION 'Tenant not found for subdomain: %. User ID: %', v_subdomain, NEW.id;
  END IF;

  -- A studio login key must be this studio's key for this email.
  IF private.is_studio_login_key(NEW.email)
     AND (NOT v_separate OR v_email IS NULL OR lower(NEW.email) <> private.studio_login_key(v_tenant_id, v_email)) THEN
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

-- A new owner's login while they create their studio: same rule as signupLoginKey().
CREATE OR REPLACE FUNCTION private.signup_login_key(p_email text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path TO ''
AS $$
  SELECT 's-' || left(encode(sha256(convert_to('signup:' || lower(btrim(p_email)), 'UTF8')), 'hex'), 48)
         || '@login.opalswift.com'
$$;
REVOKE ALL ON FUNCTION private.signup_login_key(text) FROM PUBLIC, anon, authenticated;

-- Self-serve sign-up with separate logins: a new owner signs up under signup_login_key, so the
-- same email's logins at other studios never get in the way. When the studio is made, the
-- login moves to that studio's key. A login already in real-email form works as before.
CREATE OR REPLACE FUNCTION public.create_self_serve_studio(p_user_id uuid, p_name text, p_subdomain text, p_plan text, p_vertical text, p_language_default text, p_country text, p_currency text, p_phone_region text, p_payment_provider text, p_invoicing_provider text, p_primary_color text, p_accent_color text, p_terms_version text, p_terms_language text, p_ip_address inet DEFAULT NULL::inet, p_user_agent text DEFAULT NULL::text, p_trial_ends_at timestamp with time zone DEFAULT NULL::timestamp with time zone, p_bookings_close_at timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_auth_email TEXT;
  v_email      TEXT;
  v_confirmed  TIMESTAMPTZ;
  v_meta       JSONB;
  v_tenant_id  UUID;
  v_keyed      BOOLEAN;
  v_login      TEXT;
BEGIN
  -- One request at a time per account, so two tabs cannot create two studios.
  PERFORM pg_advisory_xact_lock(hashtextextended('create_self_serve_studio:' || p_user_id::text, 0));

  SELECT lower(u.email), u.email_confirmed_at, u.raw_user_meta_data INTO v_auth_email, v_confirmed, v_meta
  FROM auth.users u WHERE u.id = p_user_id;

  IF v_auth_email IS NULL THEN
    RAISE EXCEPTION 'account_not_found';
  END IF;
  IF v_confirmed IS NULL THEN
    RAISE EXCEPTION 'email_not_confirmed';
  END IF;

  v_keyed := private.is_studio_login_key(v_auth_email);
  IF v_keyed THEN
    v_email := NULLIF(lower(btrim(v_meta ->> 'email')), '');
    -- Only a sign-up login (never a studio's login) may create a studio this way.
    IF v_email IS NULL OR v_auth_email <> private.signup_login_key(v_email) THEN
      RAISE EXCEPTION 'account_has_studio';
    END IF;
  ELSE
    v_email := v_auth_email;
  END IF;

  -- One studio per login: a profile means this login already belongs to a studio (or is the
  -- platform owner). The same email at other studios is a different login and doesn't count.
  IF EXISTS (SELECT 1 FROM user_profiles p WHERE p.id = p_user_id)
     OR (NOT v_keyed AND EXISTS (SELECT 1 FROM user_profiles p WHERE lower(p.email) = v_email)) THEN
    RAISE EXCEPTION 'account_has_studio';
  END IF;

  IF p_terms_version IS NULL OR length(trim(p_terms_version)) NOT BETWEEN 1 AND 64 THEN
    RAISE EXCEPTION 'terms_not_accepted';
  END IF;
  IF NOT public.is_legal_language(p_terms_language) THEN
    RAISE EXCEPTION 'p_terms_language must be he or en';
  END IF;
  IF p_trial_ends_at IS NOT NULL AND (p_trial_ends_at <= now() OR p_trial_ends_at > now() + interval '62 days') THEN
    RAISE EXCEPTION 'p_trial_ends_at must be in the next 62 days';
  END IF;
  IF p_bookings_close_at IS NOT NULL AND (p_trial_ends_at IS NULL OR p_bookings_close_at < p_trial_ends_at) THEN
    RAISE EXCEPTION 'p_bookings_close_at must be after p_trial_ends_at';
  END IF;

  -- Validates everything else (name, reserved/taken subdomain, vertical, providers, colours).
  v_tenant_id := provision_studio(
    p_name, p_subdomain, p_plan, p_vertical, v_email,
    p_language_default, p_country, p_currency, p_phone_region,
    p_payment_provider, p_invoicing_provider, p_primary_color, p_accent_color
  );

  UPDATE tenants
     SET signup_source = 'self_serve',
         trial_ends_at = coalesce(p_trial_ends_at, trial_ends_at),
         bookings_close_at = coalesce(p_bookings_close_at, bookings_close_at)
   WHERE id = v_tenant_id;

  INSERT INTO user_profiles (id, tenant_id, role, email, language, created_at, updated_at)
  VALUES (p_user_id, v_tenant_id, ARRAY['tenant_admin'], v_email, p_language_default, now(), now());

  INSERT INTO legal_acceptances (
    tenant_id, user_id, document, document_version, language,
    accepted_by_role, ip_address, user_agent
  )
  SELECT v_tenant_id, p_user_id, d, trim(p_terms_version), p_terms_language,
         'tenant_admin', p_ip_address, left(p_user_agent, 500)
  FROM unnest(ARRAY['platform_terms', 'dpa', 'opalswift_privacy']) AS d;

  -- The new owner's login becomes this studio's login, under the studio's own key, and the
  -- studio is one with separate logins (every login there keyed). Same transaction, so a
  -- studio never exists without its owner's login. The same email's logins at other studios
  -- are never touched and never named.
  IF v_keyed THEN
    v_login := private.studio_login_key(v_tenant_id, v_email);
    UPDATE tenants SET separate_logins = true WHERE id = v_tenant_id;
    UPDATE auth.users
       SET email = v_login,
           raw_user_meta_data = coalesce(raw_user_meta_data, '{}'::jsonb)
                                || jsonb_build_object('email', v_email, 'subdomain', p_subdomain),
           updated_at = now()
     WHERE id = p_user_id;
    UPDATE auth.identities
       SET identity_data = coalesce(identity_data, '{}'::jsonb)
                           || jsonb_build_object('email', v_login),
           updated_at = now()
     WHERE user_id = p_user_id AND provider = 'email';
  END IF;

  RETURN v_tenant_id;
END;
$function$;
