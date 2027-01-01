-- An email a client types themselves, and a WhatsApp "verified" mark, stand only for what was checked.
--
-- 1. The studio's client discounts and the sibling discount match a family by its emails. A client can
--    edit the email on their own people rows, so an email a client typed now counts for that matching
--    only when it is that person's confirmed sign-in email. Emails the studio or the server saved count
--    as before, so no family's discount changes today. The email itself is always saved as typed.
-- 2. whatsapp_verified is set only by the code check (the server). A client's own write can't set it,
--    and a client changing the number clears it, so a mark always belongs to the number that was checked.
-- 3. A person's sign-in link (user_profile_id) and status are the studio's or the server's: a client's own
--    write keeps them as they were (a new row starts unlinked), like the signed-form date.
-- 4. An enrolment a client adds: the age snapshot is the studio's, and the term follows the class.
-- 5. is_client_direct_write answers only about the caller's own studio.
-- All use public.is_client_direct_write from 20270101204833: a write straight through the API by
-- someone who is not the studio's admin. The app's own database functions and the server are untouched.
-- Undo: drop the new triggers, restore person_contact_emails from 20261229150000 and the two functions
-- from 20270101204833.
SET lock_timeout = '10s';

-- safe: a new column with a default; nothing reads it until the function below.
ALTER TABLE public.people ADD COLUMN IF NOT EXISTS email_typed_by_client BOOLEAN NOT NULL DEFAULT false;
COMMENT ON COLUMN public.people.email_typed_by_client IS
  'True when a client typed this email themselves (not the studio or the server). Discount matching then trusts it only when it is the person''s confirmed sign-in email.';

CREATE OR REPLACE FUNCTION private.client_typed_email_is_marked()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  v_client boolean := false;
BEGIN
  -- Two steps: SQL doesn't promise to stop at the first part of an AND, and other roles need no check.
  IF current_user IN ('authenticated', 'anon') THEN
    v_client := public.is_client_direct_write(NEW.tenant_id);
  END IF;
  IF TG_OP = 'INSERT' THEN
    NEW.email_typed_by_client := v_client AND NEW.email IS NOT NULL;
  ELSIF lower(btrim(COALESCE(NEW.email, ''))) IS DISTINCT FROM lower(btrim(COALESCE(OLD.email, ''))) THEN
    NEW.email_typed_by_client := v_client AND NEW.email IS NOT NULL;
  ELSIF v_client THEN
    NEW.email_typed_by_client := OLD.email_typed_by_client;  -- a client can't clear the mark
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS people_client_typed_email ON public.people;
CREATE TRIGGER people_client_typed_email
  BEFORE INSERT OR UPDATE OF email, email_typed_by_client ON public.people
  FOR EACH ROW
  EXECUTE FUNCTION private.client_typed_email_is_marked();

-- The family's emails for discount matching. Same as before, except that an email a client typed
-- counts only when it is that person's confirmed sign-in email.
CREATE OR REPLACE FUNCTION private.person_contact_emails(p_person uuid)
RETURNS text[]
LANGUAGE plpgsql  -- plpgsql, not sql: auth.users is read at run time (the test image's auth schema is older)
STABLE
SET search_path TO 'public'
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
    WHERE p.id = p_person
  ) x;
  RETURN v_emails;
END;
$$;

-- WhatsApp: only the code check marks a number verified.
CREATE OR REPLACE FUNCTION private.client_keeps_whatsapp_check()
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
  IF TG_OP = 'INSERT' THEN
    NEW.whatsapp_verified := false;
  ELSIF NEW.whatsapp_number IS DISTINCT FROM OLD.whatsapp_number THEN
    NEW.whatsapp_verified := false;
  ELSE
    NEW.whatsapp_verified := OLD.whatsapp_verified;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS contact_preferences_client_keeps_whatsapp_check ON public.contact_preferences;
CREATE TRIGGER contact_preferences_client_keeps_whatsapp_check
  BEFORE INSERT OR UPDATE OF whatsapp_verified, whatsapp_number ON public.contact_preferences
  FOR EACH ROW
  EXECUTE FUNCTION private.client_keeps_whatsapp_check();

-- 5. Only about the caller's own studio: another studio's id is "not an admin" (a client, for the triggers).
CREATE OR REPLACE FUNCTION public.is_client_direct_write(p_tenant_id uuid)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF is_super_admin() THEN
    RETURN false;
  END IF;
  RETURN NOT EXISTS (
    SELECT 1 FROM user_profiles up
    WHERE up.id = auth.uid() AND up.tenant_id = p_tenant_id AND up.tenant_id = get_my_tenant_id()
      AND 'tenant_admin' = ANY(up.role)
  );
END;
$$;

-- 3. The sign-in link and status on a person.
CREATE OR REPLACE FUNCTION private.client_person_keeps_signed_form()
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
  IF TG_OP = 'UPDATE' THEN
    NEW.waiver_accepted_at := OLD.waiver_accepted_at;
    NEW.waiver_version := OLD.waiver_version;
    NEW.user_profile_id := OLD.user_profile_id;
    NEW.status := OLD.status;
  ELSE
    NEW.waiver_accepted_at := NULL;
    NEW.waiver_version := NULL;
    NEW.user_profile_id := NULL;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS people_client_keeps_signed_form ON public.people;
CREATE TRIGGER people_client_keeps_signed_form
  BEFORE INSERT OR UPDATE OF waiver_accepted_at, waiver_version, user_profile_id, status ON public.people
  FOR EACH ROW
  EXECUTE FUNCTION private.client_person_keeps_signed_form();

-- 4. An enrolment a client adds: no age snapshot of their own, and the class's own term.
CREATE OR REPLACE FUNCTION private.client_enrolment_age_and_term()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  v_season uuid;
BEGIN
  IF current_user NOT IN ('authenticated', 'anon') THEN
    RETURN NEW;
  END IF;
  IF NOT public.is_client_direct_write(NEW.tenant_id) THEN
    RETURN NEW;
  END IF;
  NEW.age_at_season_start := NULL;
  SELECT o.season_id INTO v_season FROM offerings o WHERE o.id = NEW.offering_id AND o.tenant_id = NEW.tenant_id;
  IF v_season IS NOT NULL THEN
    NEW.season_id := v_season;
  END IF;
  RETURN NEW;
END;
$$;

-- Named to run right after engagements_aa_client_keeps_studio_fields, before the discount triggers.
DROP TRIGGER IF EXISTS engagements_ab_client_age_and_term ON public.engagements;
CREATE TRIGGER engagements_ab_client_age_and_term
  BEFORE INSERT ON public.engagements
  FOR EACH ROW
  EXECUTE FUNCTION private.client_enrolment_age_and_term();
