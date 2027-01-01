-- Follow-up to 20270101222501 (a client's own writes).
-- 1. A person a client adds starts 'active'; only the studio or the server sets another status.
-- 2. An enrolment a client adds gets its age snapshot worked out here (engagement_age_at_season_start,
--    the same rule the app's own enrolment functions use), instead of being left empty.
-- 3. Its term always follows the class: none when the class has none.
-- 4. person_contact_emails gets pg_temp last on its search_path, like the other functions.
-- Undo: restore the two functions from 20270101222501 and drop pg_temp from the search_path.
SET lock_timeout = '10s';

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
    NEW.status := 'active';  -- a new person starts active; only the studio changes it
  END IF;
  RETURN NEW;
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
  -- The age snapshot, worked out from the person's date of birth and the term's start.
  -- A date of birth after the term starts gives no age (the column allows none below 0).
  NEW.age_at_season_start := NULLIF(GREATEST(public.engagement_age_at_season_start(NEW.person_id, NEW.offering_id), -1), -1);
  RETURN NEW;
END;
$$;

ALTER FUNCTION private.person_contact_emails(uuid) SET search_path = public, pg_temp;
