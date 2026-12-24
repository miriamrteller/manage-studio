-- =============================================================================
-- Where clients came from (owner, 24 Dec 2026)
--
-- Each studio keeps its own list of where clients come from: our ready-made
-- channels (leads.channel, LEAD_CHANNELS in packages/shared/src/leadChannels.ts)
-- plus its own names (Networking, Referral fee, Word of mouth ...). A ready-made
-- channel can be hidden. Leads and clients say where they came from and, if
-- known, who sent them: a client of the studio, or a name as typed.
--
-- * client_sources: the studio's own names (name) and hidden ready-made
--   channels (channel + hidden). One row is one or the other.
-- * leads.source_id: the studio's own name (leads.channel is then 'other').
-- * people.came_from_channel / came_from_source_id: a ready-made channel or
--   the studio's own name, never both.
-- * referred_by_person_id / referred_by_name on leads and people.
-- * When a lead becomes a client, the client gets the lead's "came from" and
--   "who sent them", where theirs are still empty (trigger). Leads already
--   converted fill their clients the same way once, below.
-- * import_clients takes came_from (text, or a ready-made channel the screen
--   matched) and referred_by (text) per client. A client the sheet matches
--   (email, phone, then name) only gets them where theirs are empty, like the
--   email fill, so the same sheet can be imported again to add them.
--
-- ADDITIVE: new table, new nullable columns, a trigger, import_clients
-- redefined with the same signature.
-- =============================================================================

CREATE TABLE IF NOT EXISTS client_sources (
  id          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   UUID        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name        TEXT,
  channel     TEXT,
  hidden      BOOLEAN     NOT NULL DEFAULT false,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT client_sources_name_or_channel CHECK ((name IS NULL) <> (channel IS NULL)),
  CONSTRAINT client_sources_name_length CHECK (name IS NULL OR char_length(btrim(name)) BETWEEN 1 AND 80),
  CONSTRAINT client_sources_channel_check CHECK (channel IS NULL OR channel IN (
    'email', 'website', 'whatsapp', 'linkedin', 'instagram',
    'facebook', 'google', 'sms', 'flyer', 'direct',
    'phone', 'walk_in', 'referral', 'other'
  ))
);

COMMENT ON TABLE client_sources IS
  'A studio''s own "where clients come from" names (name), and ready-made lead channels it hid (channel + hidden). Owner 24 Dec 2026.';

CREATE UNIQUE INDEX IF NOT EXISTS client_sources_tenant_name
  ON client_sources (tenant_id, lower(btrim(name))) WHERE name IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS client_sources_tenant_channel
  ON client_sources (tenant_id, channel) WHERE channel IS NOT NULL;

ALTER TABLE client_sources ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS client_sources_super_admin ON client_sources;
CREATE POLICY client_sources_super_admin ON client_sources FOR ALL USING (is_super_admin());
DROP POLICY IF EXISTS client_sources_admin_manage ON client_sources;
CREATE POLICY client_sources_admin_manage ON client_sources FOR ALL
  USING (tenant_id = get_my_tenant_id() AND is_my_studio_admin())
  WITH CHECK (tenant_id = get_my_tenant_id() AND is_my_studio_admin());
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE client_sources TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE client_sources TO service_role;

-- --- Leads -------------------------------------------------------------------
ALTER TABLE leads ADD COLUMN IF NOT EXISTS source_id UUID REFERENCES client_sources(id) ON DELETE SET NULL;
ALTER TABLE leads ADD COLUMN IF NOT EXISTS referred_by_person_id UUID REFERENCES people(id) ON DELETE SET NULL;
ALTER TABLE leads ADD COLUMN IF NOT EXISTS referred_by_name TEXT;
ALTER TABLE leads DROP CONSTRAINT IF EXISTS leads_referred_by_name_length;
ALTER TABLE leads ADD CONSTRAINT leads_referred_by_name_length
  CHECK (referred_by_name IS NULL OR char_length(referred_by_name) <= 200);
CREATE INDEX IF NOT EXISTS leads_source_id_idx ON leads (source_id) WHERE source_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS leads_referred_by_person_id_idx ON leads (referred_by_person_id) WHERE referred_by_person_id IS NOT NULL;

-- --- Clients (people) ----------------------------------------------------------
ALTER TABLE people ADD COLUMN IF NOT EXISTS came_from_channel TEXT;
ALTER TABLE people ADD COLUMN IF NOT EXISTS came_from_source_id UUID REFERENCES client_sources(id) ON DELETE SET NULL;
ALTER TABLE people ADD COLUMN IF NOT EXISTS referred_by_person_id UUID REFERENCES people(id) ON DELETE SET NULL;
ALTER TABLE people ADD COLUMN IF NOT EXISTS referred_by_name TEXT;
ALTER TABLE people DROP CONSTRAINT IF EXISTS people_came_from_channel_check;
ALTER TABLE people ADD CONSTRAINT people_came_from_channel_check CHECK (came_from_channel IS NULL OR came_from_channel IN (
  'email', 'website', 'whatsapp', 'linkedin', 'instagram',
  'facebook', 'google', 'sms', 'flyer', 'direct',
  'phone', 'walk_in', 'referral', 'other'
));
ALTER TABLE people DROP CONSTRAINT IF EXISTS people_came_from_one;
ALTER TABLE people ADD CONSTRAINT people_came_from_one
  CHECK (came_from_channel IS NULL OR came_from_source_id IS NULL);
ALTER TABLE people DROP CONSTRAINT IF EXISTS people_referred_by_name_length;
ALTER TABLE people ADD CONSTRAINT people_referred_by_name_length
  CHECK (referred_by_name IS NULL OR char_length(referred_by_name) <= 200);
ALTER TABLE people DROP CONSTRAINT IF EXISTS people_referred_by_not_self;
ALTER TABLE people ADD CONSTRAINT people_referred_by_not_self
  CHECK (referred_by_person_id IS NULL OR referred_by_person_id <> id);
CREATE INDEX IF NOT EXISTS people_came_from_source_id_idx ON people (came_from_source_id) WHERE came_from_source_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS people_referred_by_person_id_idx ON people (referred_by_person_id) WHERE referred_by_person_id IS NOT NULL;

-- A lead or client may only point at its own studio's names and clients.
CREATE OR REPLACE FUNCTION came_from_same_studio()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_source UUID;
BEGIN
  -- people.came_from_source_id or leads.source_id (a record has only its own table's fields).
  v_source := (to_jsonb(NEW) ->> CASE WHEN TG_TABLE_NAME = 'people' THEN 'came_from_source_id' ELSE 'source_id' END)::uuid;
  IF v_source IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM client_sources s WHERE s.id = v_source AND s.tenant_id = NEW.tenant_id AND s.name IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'came from: not one of this studio''s names';
  END IF;
  IF NEW.referred_by_person_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM people p WHERE p.id = NEW.referred_by_person_id AND p.tenant_id = NEW.tenant_id
  ) THEN
    RAISE EXCEPTION 'who sent them: not a client of this studio';
  END IF;
  NEW.referred_by_name := NULLIF(btrim(coalesce(NEW.referred_by_name, '')), '');
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trigger_people_came_from_same_studio ON people;
CREATE TRIGGER trigger_people_came_from_same_studio
  BEFORE INSERT OR UPDATE OF came_from_source_id, referred_by_person_id, referred_by_name ON people
  FOR EACH ROW EXECUTE FUNCTION came_from_same_studio();
DROP TRIGGER IF EXISTS trigger_leads_came_from_same_studio ON leads;
CREATE TRIGGER trigger_leads_came_from_same_studio
  BEFORE INSERT OR UPDATE OF source_id, referred_by_person_id, referred_by_name ON leads
  FOR EACH ROW EXECUTE FUNCTION came_from_same_studio();

-- --- A lead that becomes a client passes on where it came from ----------------
-- The client is the account holder of the account the lead became (projects,
-- appointments), or of the enrolment's family (classes), else the enrolled person.
CREATE OR REPLACE FUNCTION lead_client_person(p_lead leads)
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT coalesce(
    (SELECT a.person_id FROM accounts a
      WHERE a.id = p_lead.converted_account_id AND a.tenant_id = p_lead.tenant_id),
    (SELECT coalesce(a.person_id, e.person_id)
       FROM engagements e
       LEFT JOIN people ep ON ep.id = e.person_id
       LEFT JOIN accounts a ON a.id = coalesce(e.billing_account_id, ep.account_id)
      WHERE e.id = p_lead.converted_engagement_id AND e.tenant_id = p_lead.tenant_id)
  );
$$;
REVOKE ALL ON FUNCTION lead_client_person(leads) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION lead_came_from_follows_client(p_lead leads)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_person UUID := lead_client_person(p_lead);
BEGIN
  IF v_person IS NULL THEN
    RETURN;
  END IF;
  UPDATE people p
  SET came_from_channel = CASE WHEN p_lead.source_id IS NULL THEN p_lead.channel END,
      came_from_source_id = p_lead.source_id,
      updated_at = now()
  WHERE p.id = v_person AND p.tenant_id = p_lead.tenant_id
    AND p.came_from_channel IS NULL AND p.came_from_source_id IS NULL;
  IF (p_lead.referred_by_person_id IS NOT NULL OR p_lead.referred_by_name IS NOT NULL)
     AND p_lead.referred_by_person_id IS DISTINCT FROM v_person THEN
    UPDATE people p
    SET referred_by_person_id = p_lead.referred_by_person_id,
        referred_by_name = CASE WHEN p_lead.referred_by_person_id IS NULL THEN p_lead.referred_by_name END,
        updated_at = now()
    WHERE p.id = v_person AND p.tenant_id = p_lead.tenant_id
      AND p.referred_by_person_id IS NULL AND p.referred_by_name IS NULL;
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION lead_came_from_follows_client(leads) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION lead_came_from_on_convert()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF (NEW.converted_account_id IS NOT NULL AND NEW.converted_account_id IS DISTINCT FROM OLD.converted_account_id)
     OR (NEW.converted_engagement_id IS NOT NULL AND NEW.converted_engagement_id IS DISTINCT FROM OLD.converted_engagement_id) THEN
    PERFORM lead_came_from_follows_client(NEW);
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION lead_came_from_on_convert() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trigger_lead_came_from_on_convert ON leads;
CREATE TRIGGER trigger_lead_came_from_on_convert
  AFTER UPDATE OF converted_account_id, converted_engagement_id ON leads
  FOR EACH ROW EXECUTE FUNCTION lead_came_from_on_convert();

-- Leads that already became clients fill their clients' new, empty fields once
-- (oldest lead first, so a client's first lead wins).
DO $$
DECLARE
  v_lead leads;
BEGIN
  FOR v_lead IN
    SELECT * FROM leads
    WHERE converted_account_id IS NOT NULL OR converted_engagement_id IS NOT NULL
    ORDER BY created_at
  LOOP
    PERFORM lead_came_from_follows_client(v_lead);
  END LOOP;
END;
$$;

-- --- Client import -------------------------------------------------------------
-- The studio's own name for a source, made if new (same name, any case and
-- spaces, is the same source).
CREATE OR REPLACE FUNCTION client_import_source_id(p_tenant_id UUID, p_name TEXT)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_name TEXT := left(NULLIF(regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g'), ''), 80);
  v_id   UUID;
BEGIN
  IF v_name IS NULL THEN
    RETURN NULL;
  END IF;
  SELECT s.id INTO v_id FROM client_sources s
  WHERE s.tenant_id = p_tenant_id AND s.name IS NOT NULL AND lower(btrim(s.name)) = lower(v_name);
  IF v_id IS NULL THEN
    INSERT INTO client_sources (tenant_id, name) VALUES (p_tenant_id, v_name)
    ON CONFLICT DO NOTHING
    RETURNING id INTO v_id;
    IF v_id IS NULL THEN
      SELECT s.id INTO v_id FROM client_sources s
      WHERE s.tenant_id = p_tenant_id AND s.name IS NOT NULL AND lower(btrim(s.name)) = lower(v_name);
    END IF;
  END IF;
  RETURN v_id;
END;
$$;
REVOKE ALL ON FUNCTION client_import_source_id(UUID, TEXT) FROM PUBLIC, anon, authenticated;

-- One sheet row's "came from" onto a client, where theirs is empty. Returns true
-- when it filled it.
CREATE OR REPLACE FUNCTION client_import_set_came_from(p_tenant_id UUID, p_person_id UUID, p_row JSONB)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_channel TEXT := NULLIF(btrim(coalesce(p_row->>'came_from_channel', '')), '');
  v_source  UUID;
BEGIN
  IF v_channel IS NOT NULL AND v_channel NOT IN (
    'email', 'website', 'whatsapp', 'linkedin', 'instagram',
    'facebook', 'google', 'sms', 'flyer', 'direct',
    'phone', 'walk_in', 'referral', 'other'
  ) THEN
    v_channel := NULL;
  END IF;
  IF v_channel IS NULL THEN
    v_source := client_import_source_id(p_tenant_id, p_row->>'came_from');
  END IF;
  IF v_channel IS NULL AND v_source IS NULL THEN
    RETURN false;
  END IF;
  UPDATE people p
  SET came_from_channel = v_channel, came_from_source_id = v_source, updated_at = now()
  WHERE p.id = p_person_id AND p.tenant_id = p_tenant_id
    AND p.came_from_channel IS NULL AND p.came_from_source_id IS NULL;
  RETURN FOUND;
END;
$$;
REVOKE ALL ON FUNCTION client_import_set_came_from(UUID, UUID, JSONB) FROM PUBLIC, anon, authenticated;

-- "Who sent them" for the clients of one import, after every row is in, so a
-- name can point at a client further down the same sheet. A name that is
-- exactly one client of the studio (case and spaces ignored) links to them;
-- otherwise it is kept as written. Only clients whose "who" is empty.
CREATE OR REPLACE FUNCTION client_import_set_referrals(p_tenant_id UUID, p_people UUID[], p_names TEXT[])
RETURNS INT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_i      INT;
  v_name   TEXT;
  v_match  UUID;
  v_count  INT;
  v_filled INT := 0;
BEGIN
  IF p_people IS NULL THEN
    RETURN 0;
  END IF;
  FOR v_i IN 1 .. coalesce(array_length(p_people, 1), 0) LOOP
    v_name := left(NULLIF(regexp_replace(btrim(coalesce(p_names[v_i], '')), '\s+', ' ', 'g'), ''), 200);
    CONTINUE WHEN v_name IS NULL OR p_people[v_i] IS NULL;
    SELECT count(*), min(p.id::text)::uuid INTO v_count, v_match
    FROM people p
    WHERE p.tenant_id = p_tenant_id AND p.id <> p_people[v_i]
      AND lower(regexp_replace(btrim(p.name), '\s+', ' ', 'g')) = lower(v_name);
    UPDATE people p
    SET referred_by_person_id = CASE WHEN v_count = 1 THEN v_match END,
        referred_by_name = CASE WHEN v_count = 1 THEN NULL ELSE v_name END,
        updated_at = now()
    WHERE p.id = p_people[v_i] AND p.tenant_id = p_tenant_id
      AND p.referred_by_person_id IS NULL AND p.referred_by_name IS NULL;
    IF FOUND THEN
      v_filled := v_filled + 1;
    END IF;
  END LOOP;
  RETURN v_filled;
END;
$$;
REVOKE ALL ON FUNCTION client_import_set_referrals(UUID, UUID[], TEXT[]) FROM PUBLIC, anon, authenticated;

-- import_clients as in 20261119172820, plus came_from / referred_by per client.
CREATE OR REPLACE FUNCTION public.import_clients(
  p_file_name  TEXT,
  p_sheet_name TEXT,
  p_mapping    JSONB,
  p_clients    JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid          UUID := auth.uid();
  v_tenant_id    UUID := client_import_admin_tenant();
  v_photographer BOOLEAN;
  v_families     BOOLEAN;
  v_batch_id     UUID;
  v_row          JSONB;
  v_student      JSONB;
  v_idx          INT := 0;
  v_name         TEXT;
  v_email        TEXT;
  v_phone        TEXT;
  v_family_name  TEXT;
  v_student_name TEXT;
  v_dob          DATE;
  v_person_id    UUID;
  v_account_id   UUID;
  v_child_id     UUID;
  v_has_students BOOLEAN;
  v_clients      INT := 0;
  v_students     INT := 0;
  v_skipped      INT := 0;
  v_shoots       INT := 0;
  v_existing_id  UUID;
  v_links        JSONB := '[]'::jsonb;
  v_emails_added INT := 0;
  v_came_from    INT := 0;
  v_referrals    INT := 0;
  v_ref_people   UUID[] := '{}';
  v_ref_names    TEXT[] := '{}';
BEGIN
  IF p_clients IS NULL OR jsonb_typeof(p_clients) <> 'array' THEN
    RAISE EXCEPTION 'clients must be an array';
  END IF;
  IF jsonb_array_length(p_clients) = 0 THEN
    RAISE EXCEPTION 'no clients to import';
  END IF;
  IF jsonb_array_length(p_clients) > 10000 THEN
    RAISE EXCEPTION 'at most 10000 clients per import';
  END IF;

  SELECT t.skin = 'photographer', t.family_accounts AND coalesce(t.skin, '') <> 'photographer'
  INTO v_photographer, v_families
  FROM tenants t WHERE t.id = v_tenant_id;

  INSERT INTO client_import_batches (tenant_id, file_name, sheet_name, mapping, created_by)
  VALUES (
    v_tenant_id,
    left(coalesce(nullif(trim(p_file_name), ''), 'spreadsheet'), 255),
    left(nullif(trim(p_sheet_name), ''), 255),
    CASE WHEN jsonb_typeof(p_mapping) = 'object' THEN p_mapping ELSE '{}'::jsonb END,
    v_uid
  )
  RETURNING id INTO v_batch_id;

  FOR v_row IN SELECT value FROM jsonb_array_elements(p_clients) LOOP
    v_idx := v_idx + 1;
    IF jsonb_typeof(v_row) <> 'object' THEN
      RAISE EXCEPTION 'client %: must be an object', v_idx;
    END IF;
    v_name := left(NULLIF(trim(coalesce(v_row->>'name', '')), ''), 200);
    IF v_name IS NULL THEN
      RAISE EXCEPTION 'client %: name is required', v_idx;
    END IF;
    v_email := NULLIF(lower(trim(coalesce(v_row->>'email', ''))), '');
    IF v_email IS NOT NULL AND (char_length(v_email) > 320 OR v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$') THEN
      v_email := NULL;
    END IF;
    v_phone := left(NULLIF(trim(coalesce(v_row->>'phone', '')), ''), 40);

    -- Already a client? The screen sends person_id for a client it matched (email,
    -- phone, or a same-name client the studio did not add again); otherwise the same
    -- email or phone, including earlier rows of this sheet. The client is not added
    -- again, but their past shoots are.
    v_existing_id := NULL;
    IF NULLIF(v_row->>'person_id', '') IS NOT NULL THEN
      BEGIN
        SELECT p.id INTO v_existing_id FROM people p
        WHERE p.id = (v_row->>'person_id')::uuid AND p.tenant_id = v_tenant_id;
      EXCEPTION WHEN invalid_text_representation THEN
        v_existing_id := NULL;
      END;
      IF v_existing_id IS NULL THEN
        RAISE EXCEPTION 'client %: client not found', v_idx;
      END IF;
    ELSE
      SELECT f.person_id INTO v_existing_id FROM client_import_find_client(v_tenant_id, v_email, v_phone) f;
    END IF;
    IF v_existing_id IS NOT NULL THEN
      v_skipped := v_skipped + 1;
      -- The client has no email yet and this row has one that no other client uses:
      -- keep it, so the studio can email them (19 Nov 2026: a re-imported sheet's
      -- emails were dropped, and Send gallery said "no client email").
      IF v_email IS NOT NULL THEN
        UPDATE people p SET email = v_email, updated_at = now()
        WHERE p.id = v_existing_id
          AND NULLIF(trim(coalesce(p.email, '')), '') IS NULL
          AND NOT EXISTS (
            SELECT 1 FROM people o
            WHERE o.tenant_id = v_tenant_id AND o.id <> v_existing_id AND lower(o.email) = v_email
          );
        IF FOUND THEN
          v_emails_added := v_emails_added + 1;
        END IF;
      END IF;
      v_shoots := v_shoots + client_import_add_shoots(v_tenant_id, v_batch_id, v_existing_id, v_row->'shoots');
      v_links := v_links || client_import_shoot_links(v_tenant_id, v_idx - 1, v_existing_id, v_row->'shoots');
      -- Where they came from and who sent them: only where the client's are empty,
      -- so the same sheet can be imported again to add them (24 Dec 2026).
      IF client_import_set_came_from(v_tenant_id, v_existing_id, v_row) THEN
        v_came_from := v_came_from + 1;
      END IF;
      IF NULLIF(btrim(coalesce(v_row->>'referred_by', '')), '') IS NOT NULL THEN
        v_ref_people := v_ref_people || v_existing_id;
        v_ref_names := v_ref_names || (v_row->>'referred_by');
      END IF;
      CONTINUE;
    END IF;

    v_has_students := v_families
      AND jsonb_typeof(v_row->'students') = 'array'
      AND EXISTS (
        SELECT 1 FROM jsonb_array_elements(v_row->'students') s
        WHERE NULLIF(trim(coalesce(s->>'name', '')), '') IS NOT NULL
      );

    IF v_photographer THEN
      -- The client a new shoot makes (job_resolve_client): their own account.
      INSERT INTO people (tenant_id, name, email, status)
      VALUES (v_tenant_id, v_name, v_email, 'active')
      RETURNING id INTO v_person_id;
      INSERT INTO accounts (tenant_id, name, person_id)
      VALUES (v_tenant_id, v_name, v_person_id)
      RETURNING id INTO v_account_id;
      UPDATE people SET account_id = v_account_id, updated_at = now() WHERE id = v_person_id;
      INSERT INTO account_members (tenant_id, account_id, person_id, role, user_profile_id)
      VALUES (v_tenant_id, v_account_id, v_person_id, 'account_holder', NULL);
      PERFORM job_store_client_phone(v_tenant_id, v_person_id, v_phone);
      INSERT INTO client_import_people (person_id, tenant_id, batch_id)
      VALUES (v_person_id, v_tenant_id, v_batch_id);

    ELSIF v_has_students THEN
      -- The family admin enrolment makes: parent, family account, students.
      INSERT INTO people (tenant_id, name, email, emergency_contact_phone, status)
      VALUES (v_tenant_id, v_name, v_email, v_phone, 'active')
      RETURNING id INTO v_person_id;
      v_family_name := left(coalesce(NULLIF(trim(coalesce(v_row->>'family_name', '')), ''), v_name), 200);
      INSERT INTO accounts (tenant_id, name, person_id)
      VALUES (v_tenant_id, v_family_name, v_person_id)
      RETURNING id INTO v_account_id;
      INSERT INTO account_members (tenant_id, account_id, person_id, role, user_profile_id)
      VALUES (v_tenant_id, v_account_id, v_person_id, 'account_holder', NULL);
      INSERT INTO client_import_people (person_id, tenant_id, batch_id)
      VALUES (v_person_id, v_tenant_id, v_batch_id);

      FOR v_student IN SELECT value FROM jsonb_array_elements(v_row->'students') LOOP
        v_student_name := left(NULLIF(trim(coalesce(v_student->>'name', '')), ''), 200);
        CONTINUE WHEN v_student_name IS NULL;
        BEGIN
          v_dob := NULLIF(v_student->>'date_of_birth', '')::date;
        EXCEPTION WHEN others THEN
          v_dob := NULL;
        END;
        IF v_dob IS NOT NULL AND (v_dob > current_date OR v_dob < DATE '1900-01-01') THEN
          v_dob := NULL;
        END IF;
        INSERT INTO people (tenant_id, name, date_of_birth, account_id, status)
        VALUES (v_tenant_id, v_student_name, v_dob, v_account_id, 'active')
        RETURNING id INTO v_child_id;
        INSERT INTO client_import_people (person_id, tenant_id, batch_id)
        VALUES (v_child_id, v_tenant_id, v_batch_id);
        v_students := v_students + 1;
      END LOOP;

    ELSE
      -- An adult client, as guest adult enrolment makes them.
      INSERT INTO people (tenant_id, name, email, emergency_contact_phone, status)
      VALUES (v_tenant_id, v_name, v_email, v_phone, 'active')
      RETURNING id INTO v_person_id;
      INSERT INTO client_import_people (person_id, tenant_id, batch_id)
      VALUES (v_person_id, v_tenant_id, v_batch_id);
    END IF;

    v_shoots := v_shoots + client_import_add_shoots(v_tenant_id, v_batch_id, v_person_id, v_row->'shoots');
    v_links := v_links || client_import_shoot_links(v_tenant_id, v_idx - 1, v_person_id, v_row->'shoots');
    IF client_import_set_came_from(v_tenant_id, v_person_id, v_row) THEN
      v_came_from := v_came_from + 1;
    END IF;
    IF NULLIF(btrim(coalesce(v_row->>'referred_by', '')), '') IS NOT NULL THEN
      v_ref_people := v_ref_people || v_person_id;
      v_ref_names := v_ref_names || (v_row->>'referred_by');
    END IF;
    v_clients := v_clients + 1;
  END LOOP;

  v_referrals := client_import_set_referrals(v_tenant_id, v_ref_people, v_ref_names);

  UPDATE client_import_batches
  SET clients_count = v_clients, students_count = v_students, skipped_count = v_skipped,
      shoots_count = v_shoots
  WHERE id = v_batch_id;

  INSERT INTO audit_log (tenant_id, actor_id, action, entity_type, entity_id, after_state)
  VALUES (
    v_tenant_id, v_uid, 'INSERT', 'client_import_batches', v_batch_id,
    jsonb_build_object('clients', v_clients, 'students', v_students, 'skipped', v_skipped, 'shoots', v_shoots,
      'emails_added', v_emails_added, 'came_from', v_came_from, 'referred_by', v_referrals)
  );

  RETURN jsonb_build_object(
    'batch_id', v_batch_id,
    'clients', v_clients,
    'students', v_students,
    'skipped', v_skipped,
    'shoots', v_shoots,
    'emails_added', v_emails_added,
    'came_from', v_came_from,
    'referred_by', v_referrals,
    'shoot_links', v_links
  );
END;
$$;
