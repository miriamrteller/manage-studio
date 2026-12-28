-- Separate logins per studio, sign-up on live (coordinator's choice B, 28 Dec 2026): a new owner
-- who signs up under the sign-up key keeps a plain login (their own email, as before separate
-- logins) when no other login has that email, so app.<root> still finds it and the studio
-- works as every studio does today. Only when another login already has the email (for
-- example a client login at another studio) does the owner's login become the new studio's
-- own key, and the studio one with separate logins. Otherwise as 20261228004917.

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
    v_email := NULLIF(lower(btrim(v_meta ->> 'login_email')), '');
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

  -- The new owner's login becomes this studio's login: their own email when no other login
  -- has it (app.<root> finds it), else the studio's own key, and then the studio is one with
  -- separate logins (every login there keyed). Same transaction, so a
  -- studio never exists without its owner's login. The same email's logins at other studios
  -- are never touched and never named.
  IF v_keyed THEN
    IF EXISTS (SELECT 1 FROM auth.users u WHERE lower(u.email) = v_email AND u.id <> p_user_id)
       OR EXISTS (SELECT 1 FROM user_profiles p WHERE lower(p.email) = v_email AND p.id <> p_user_id) THEN
      v_login := private.studio_login_key(v_tenant_id, v_email);
      UPDATE tenants SET separate_logins = true WHERE id = v_tenant_id;
    ELSE
      v_login := v_email;
    END IF;
    UPDATE auth.users
       SET email = v_login,
           raw_user_meta_data = coalesce(raw_user_meta_data, '{}'::jsonb)
                                || jsonb_build_object('login_email', v_email, 'subdomain', p_subdomain),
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
