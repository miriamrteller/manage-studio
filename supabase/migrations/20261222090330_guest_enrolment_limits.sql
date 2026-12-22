-- Guest enrolment limits: each internet connection gets a set number of tries
-- per hour per studio, set far above what one place's families can reach (an
-- open evening on one Wi-Fi). Checking an email past the limit just answers
-- "not registered", so the form carries on; adding a family past the limit is
-- refused. A request with no client address is never counted or limited.
-- The unused guest_enrolment_create_engagement RPC is closed to the public: the
-- create-enrolment-intake Edge Function does that job.

CREATE TABLE IF NOT EXISTS private.public_attempts (
  tenant_id     UUID        NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  client_key    TEXT        NOT NULL,
  action        TEXT        NOT NULL,
  window_start  TIMESTAMPTZ NOT NULL DEFAULT now(),
  attempt_count INT         NOT NULL DEFAULT 0,
  PRIMARY KEY (tenant_id, client_key, action)
);
ALTER TABLE private.public_attempts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.public_attempts FROM PUBLIC, anon, authenticated;

-- One more try by this connection for this action. True while within p_limit an hour,
-- and always true when the request carries no client address.
CREATE OR REPLACE FUNCTION private.allow_public_attempt(p_tenant_id UUID, p_action TEXT, p_limit INT)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_headers JSONB;
  v_key     TEXT;
  v_count   INT;
BEGIN
  BEGIN
    v_headers := current_setting('request.headers', true)::jsonb;
  EXCEPTION WHEN others THEN
    v_headers := NULL;
  END;
  v_key := nullif(trim(split_part(coalesce(v_headers->>'cf-connecting-ip', v_headers->>'x-forwarded-for', ''), ',', 1)), '');
  IF v_key IS NULL THEN
    RETURN true;
  END IF;

  INSERT INTO private.public_attempts AS a (tenant_id, client_key, action, window_start, attempt_count)
  VALUES (p_tenant_id, v_key, p_action, now(), 1)
  ON CONFLICT (tenant_id, client_key, action) DO UPDATE SET
    attempt_count = CASE WHEN a.window_start < now() - interval '1 hour' THEN 1 ELSE a.attempt_count + 1 END,
    window_start  = CASE WHEN a.window_start < now() - interval '1 hour' THEN now() ELSE a.window_start END
  RETURNING a.attempt_count INTO v_count;

  DELETE FROM private.public_attempts WHERE window_start < now() - interval '1 day' AND random() < 0.01;
  RETURN v_count <= p_limit;
END;
$$;
REVOKE EXECUTE ON FUNCTION private.allow_public_attempt(UUID, TEXT, INT) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.guest_enrolment_check_email(p_subdomain text, p_email text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tenant_id  UUID;
  v_registered BOOLEAN;
BEGIN
  SELECT id INTO v_tenant_id FROM tenants WHERE subdomain = trim(p_subdomain) LIMIT 1;
  IF v_tenant_id IS NULL THEN
    RAISE EXCEPTION 'Tenant not found';
  END IF;

  IF p_email IS NULL OR trim(p_email) = '' THEN
    RETURN jsonb_build_object('registered', false);
  END IF;

  IF NOT private.allow_public_attempt(v_tenant_id, 'check_email', 200) THEN
    RETURN jsonb_build_object('registered', false);
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM people
    WHERE tenant_id = v_tenant_id
      AND email IS NOT NULL
      AND lower(trim(email)) = lower(trim(p_email))
  ) INTO v_registered;

  RETURN jsonb_build_object('registered', v_registered);
END;
$$;

CREATE OR REPLACE FUNCTION public.guest_enrolment_create_adult(p_subdomain text, p_name text, p_email text, p_phone text DEFAULT NULL::text, p_date_of_birth date DEFAULT NULL::date)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tenant_id UUID;
  v_person_id UUID;
BEGIN
  SELECT id INTO v_tenant_id FROM tenants WHERE subdomain = trim(p_subdomain) LIMIT 1;
  IF v_tenant_id IS NULL THEN
    RAISE EXCEPTION 'Tenant not found';
  END IF;

  IF p_name IS NULL OR trim(p_name) = '' THEN
    RAISE EXCEPTION 'Name is required';
  END IF;
  IF p_email IS NULL OR trim(p_email) = '' THEN
    RAISE EXCEPTION 'Email is required';
  END IF;

  IF NOT private.allow_public_attempt(v_tenant_id, 'create_person', 200) THEN
    RAISE EXCEPTION 'Too many tries from this connection';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM people
    WHERE tenant_id = v_tenant_id
      AND email IS NOT NULL
      AND lower(trim(email)) = lower(trim(p_email))
  ) THEN
    RAISE EXCEPTION 'EXISTING_EMAIL';
  END IF;

  INSERT INTO people (tenant_id, name, email, emergency_contact_phone, date_of_birth, status)
  VALUES (
    v_tenant_id,
    trim(p_name),
    lower(trim(p_email)),
    NULLIF(trim(p_phone), ''),
    p_date_of_birth,
    'active'
  )
  RETURNING id INTO v_person_id;

  RETURN jsonb_build_object(
    'personId', v_person_id,
    'email', lower(trim(p_email))
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.guest_enrolment_create_family(p_subdomain text, p_guardian_name text, p_guardian_email text, p_guardian_phone text, p_student_name text, p_student_dob date)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tenant_id   UUID;
  v_guardian_id UUID;
  v_account_id  UUID;
  v_student_id  UUID;
BEGIN
  SELECT id INTO v_tenant_id FROM tenants WHERE subdomain = trim(p_subdomain) LIMIT 1;
  IF v_tenant_id IS NULL THEN
    RAISE EXCEPTION 'Tenant not found';
  END IF;

  IF p_guardian_name IS NULL OR trim(p_guardian_name) = '' THEN
    RAISE EXCEPTION 'Guardian name is required';
  END IF;
  IF p_guardian_email IS NULL OR trim(p_guardian_email) = '' THEN
    RAISE EXCEPTION 'Guardian email is required';
  END IF;
  IF p_student_name IS NULL OR trim(p_student_name) = '' THEN
    RAISE EXCEPTION 'Student name is required';
  END IF;
  IF p_student_dob IS NULL THEN
    RAISE EXCEPTION 'Student date of birth is required';
  END IF;

  IF NOT private.allow_public_attempt(v_tenant_id, 'create_person', 200) THEN
    RAISE EXCEPTION 'Too many tries from this connection';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM people
    WHERE tenant_id = v_tenant_id
      AND email IS NOT NULL
      AND lower(trim(email)) = lower(trim(p_guardian_email))
  ) THEN
    RAISE EXCEPTION 'EXISTING_EMAIL';
  END IF;

  INSERT INTO people (tenant_id, name, email, emergency_contact_phone, status)
  VALUES (
    v_tenant_id,
    trim(p_guardian_name),
    lower(trim(p_guardian_email)),
    NULLIF(trim(p_guardian_phone), ''),
    'active'
  )
  RETURNING id INTO v_guardian_id;

  INSERT INTO accounts (tenant_id, name, person_id)
  VALUES (v_tenant_id, trim(p_guardian_name) || ' family', v_guardian_id)
  RETURNING id INTO v_account_id;

  INSERT INTO people (tenant_id, name, date_of_birth, account_id, status)
  VALUES (v_tenant_id, trim(p_student_name), p_student_dob, v_account_id, 'active')
  RETURNING id INTO v_student_id;

  INSERT INTO account_members (tenant_id, account_id, person_id, role, user_profile_id)
  VALUES (v_tenant_id, v_account_id, v_guardian_id, 'account_holder', NULL);

  RETURN jsonb_build_object(
    'accountId', v_account_id,
    'guardianPersonId', v_guardian_id,
    'studentPersonId', v_student_id,
    'guardianEmail', lower(trim(p_guardian_email))
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.guest_enrolment_create_engagement(text, uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;
