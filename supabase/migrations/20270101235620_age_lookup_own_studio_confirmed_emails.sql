-- Follow-up to 20270101233620.
-- 1. engagement_age_at_season_start answers for a signed-in caller only about a person and a class in
--    the caller's own studio (or for a platform admin). The server, and the app's own functions for a
--    guest, call it with no sign-in and are unchanged. The grant stays as it is.
-- 2. person_contact_emails counts a family member's sign-in email only when it is confirmed.
-- 3. A client's enrolment for a child born after the term starts gets no age (NULL), rather than 0.
-- Undo: restore engagement_age_at_season_start from 20260608002100 and person_contact_emails from
-- 20270101222501 (with the search_path from 20270101233620), and client_enrolment_age_and_term from
-- 20270101233620.
SET lock_timeout = '10s';

CREATE OR REPLACE FUNCTION public.engagement_age_at_season_start(
  p_person_id UUID,
  p_offering_id UUID
)
RETURNS INT
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_dob DATE;
  v_season_start DATE;
  v_caller_tenant UUID;
BEGIN
  IF auth.uid() IS NOT NULL AND NOT is_super_admin() THEN
    v_caller_tenant := get_my_tenant_id();
    IF v_caller_tenant IS NULL
       OR NOT EXISTS (SELECT 1 FROM people p WHERE p.id = p_person_id AND p.tenant_id = v_caller_tenant)
       OR NOT EXISTS (SELECT 1 FROM offerings o WHERE o.id = p_offering_id AND o.tenant_id = v_caller_tenant) THEN
      RETURN NULL;
    END IF;
  END IF;

  SELECT p.date_of_birth INTO v_dob
  FROM people p
  WHERE p.id = p_person_id;

  SELECT s.start_date INTO v_season_start
  FROM offerings o
  JOIN seasons s ON s.id = o.season_id
  WHERE o.id = p_offering_id;

  IF v_dob IS NULL OR v_season_start IS NULL THEN
    RETURN NULL;
  END IF;

  RETURN EXTRACT(YEAR FROM age(v_season_start, v_dob))::INT;
END;
$$;

CREATE OR REPLACE FUNCTION private.person_contact_emails(p_person uuid)
RETURNS text[]
LANGUAGE plpgsql  -- plpgsql, not sql: auth.users is read at run time (the test image's auth schema is older)
STABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  v_emails text[];
BEGIN
  WITH trusted AS (
    SELECT p.id, p.email
    FROM people p
    WHERE p.email IS NOT NULL
      AND (
        NOT p.email_typed_by_client
        OR EXISTS (
          SELECT 1 FROM auth.users u
          WHERE u.id = p.user_profile_id AND u.email_confirmed_at IS NOT NULL
            AND lower(btrim(u.email)) = lower(btrim(p.email))
        )
      )
  )
  SELECT COALESCE(array_agg(DISTINCT lower(btrim(x.email))) FILTER (WHERE x.email IS NOT NULL AND btrim(x.email) <> ''), '{}')
  INTO v_emails
  FROM (
    SELECT t.email FROM trusted t WHERE t.id = p_person
    UNION ALL
    SELECT cp.email FROM people p JOIN accounts a ON a.id = p.account_id JOIN trusted cp ON cp.id = a.person_id
    WHERE p.id = p_person
    UNION ALL
    SELECT mp.email FROM people p JOIN account_members m ON m.account_id = p.account_id JOIN trusted mp ON mp.id = m.person_id
    WHERE p.id = p_person
    UNION ALL
    SELECT u.email FROM people p JOIN account_members m ON m.account_id = p.account_id JOIN user_profiles u ON u.id = m.user_profile_id
    JOIN auth.users au ON au.id = u.id AND au.email_confirmed_at IS NOT NULL
    WHERE p.id = p_person
  ) x;
  RETURN v_emails;
END;
$$;


CREATE OR REPLACE FUNCTION private.client_enrolment_age_and_term()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF current_user NOT IN ('authenticated', 'anon') THEN
    RETURN NEW;
  END IF;
  IF NOT public.is_client_direct_write(NEW.tenant_id) THEN
    RETURN NEW;
  END IF;
  -- The class's own term (NULL when it has none), never one the client chose.
  NEW.season_id := (SELECT o.season_id FROM offerings o WHERE o.id = NEW.offering_id AND o.tenant_id = NEW.tenant_id);
  -- The age snapshot, worked out from the person's date of birth and the term's start. A child born
  -- after the term starts has no age yet: NULL, never 0 or below.
  IF EXISTS (
    SELECT 1 FROM people p JOIN seasons s ON s.id = NEW.season_id
    WHERE p.id = NEW.person_id AND p.date_of_birth > s.start_date
  ) THEN
    NEW.age_at_season_start := NULL;
  ELSE
    NEW.age_at_season_start := public.engagement_age_at_season_start(NEW.person_id, NEW.offering_id);
  END IF;
  RETURN NEW;
END;
$$;
