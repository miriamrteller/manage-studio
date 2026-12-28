-- =============================================================================
-- Undo a client import, and "Separate them again" (owner, 24 Dec 2026, Magic
-- import plan: "Import record per row -> Not this client?, Separate them again,
-- Undo this import. Never merges two existing clients.")
--
-- * client_import_joins: each sheet row that joined a client the studio already
--   had (same email, phone or name, or chosen on the screen), with the row's own
--   details. The client's page lists them: "Not the same person? Separate them
--   again" makes a new client from the row and moves to them what that row
--   brought (its past projects and own column values).
-- * client_import_shoots.join_id: which joined row a past project came from.
--   import_clients sets opalswift.client_import_join around client_import_add_shoots,
--   and the column's default reads it, so client_import_add_shoots stays as it is.
-- * client_import_new_client: the one place a new client is made from a sheet
--   row (was inline in import_clients). Used by the import and by separating.
-- * undo_client_import(batch): removes the clients that import added, unless
--   something has happened with them since (a payment, an order, a booking or
--   class not from the sheet, a signed form, a sign-in): those are kept and
--   counted. Past projects it added to clients the studio had go too, when
--   nothing was paid or ordered on them. Own column values and waiting values from
--   it go, unless the studio has edited them since. Emails and "came from" it
--   filled into clients the studio had stay (they can't be told apart from the
--   studio's own). Ids and counts only in the audit log.
--
-- ADDITIVE: new table, new nullable column, new functions; import_clients
-- redefined with the same signature; client_import_batches gets undone_at.
-- =============================================================================

ALTER TABLE client_import_batches ADD COLUMN IF NOT EXISTS undone_at TIMESTAMPTZ;

-- The row as the screen sent it, without the screen's own choice of client.
CREATE OR REPLACE FUNCTION client_import_row_details(p_row JSONB)
RETURNS JSONB
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  SELECT coalesce(p_row, '{}'::jsonb) - 'person_id';
$$;

CREATE TABLE IF NOT EXISTS client_import_joins (
  id          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   UUID        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  batch_id    UUID        NOT NULL REFERENCES client_import_batches(id) ON DELETE CASCADE,
  person_id   UUID        NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  row_details JSONB       NOT NULL,
  -- The same row imported again is one record, not two.
  row_key     TEXT        GENERATED ALWAYS AS (md5(
                lower(coalesce(row_details->>'name', '')) || '|' ||
                lower(coalesce(row_details->>'email', '')) || '|' ||
                coalesce(row_details->>'phone', ''))) STORED,
  how         TEXT        NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT client_import_joins_how CHECK (how IN ('matched', 'chosen'))
);

COMMENT ON TABLE client_import_joins IS
  'A sheet row that joined a client the studio already had, so it can be separated again (owner, 24 Dec 2026).';

CREATE UNIQUE INDEX IF NOT EXISTS client_import_joins_once ON client_import_joins (person_id, row_key);
CREATE INDEX IF NOT EXISTS client_import_joins_batch ON client_import_joins (batch_id);
CREATE INDEX IF NOT EXISTS client_import_joins_tenant ON client_import_joins (tenant_id);

ALTER TABLE client_import_joins ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS client_import_joins_super_admin ON client_import_joins;
CREATE POLICY client_import_joins_super_admin ON client_import_joins FOR ALL USING (is_super_admin());
DROP POLICY IF EXISTS client_import_joins_admin_read ON client_import_joins;
CREATE POLICY client_import_joins_admin_read ON client_import_joins FOR SELECT
  USING (tenant_id = (SELECT get_my_tenant_id()) AND (SELECT is_my_studio_admin()));
-- "That's right, the same person": the studio may clear the record.
DROP POLICY IF EXISTS client_import_joins_admin_delete ON client_import_joins;
CREATE POLICY client_import_joins_admin_delete ON client_import_joins FOR DELETE
  USING (tenant_id = (SELECT get_my_tenant_id()) AND (SELECT is_my_studio_admin()));
GRANT SELECT, DELETE ON TABLE client_import_joins TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE client_import_joins TO service_role;

ALTER TABLE client_import_shoots ADD COLUMN IF NOT EXISTS join_id UUID
  REFERENCES client_import_joins(id) ON DELETE SET NULL
  DEFAULT NULLIF(current_setting('opalswift.client_import_join', true), '')::uuid;
CREATE INDEX IF NOT EXISTS client_import_shoots_join ON client_import_shoots (join_id) WHERE join_id IS NOT NULL;

-- A new client from a sheet row, as the studio's way of working makes them:
-- photographer = own account (job_resolve_client); family studio with students =
-- parent, family and students; else an adult client. Returns {person_id, students}.
CREATE OR REPLACE FUNCTION client_import_new_client(
  p_tenant_id    UUID,
  p_batch_id     UUID,
  p_name         TEXT,
  p_email        TEXT,
  p_phone        TEXT,
  p_row          JSONB,
  p_photographer BOOLEAN,
  p_families     BOOLEAN
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tenant_id    UUID := p_tenant_id;
  v_batch_id     UUID := p_batch_id;
  v_name         TEXT := p_name;
  v_email        TEXT := p_email;
  v_phone        TEXT := p_phone;
  v_row          JSONB := p_row;
  v_photographer BOOLEAN := p_photographer;
  v_families     BOOLEAN := p_families;
  v_has_students BOOLEAN;
  v_person_id    UUID;
  v_account_id   UUID;
  v_child_id     UUID;
  v_family_name  TEXT;
  v_student      JSONB;
  v_student_name TEXT;
  v_dob          DATE;
  v_students     INT := 0;
BEGIN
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


  RETURN jsonb_build_object('person_id', v_person_id, 'students', v_students);
END;
$$;

REVOKE ALL ON FUNCTION client_import_new_client(UUID, UUID, TEXT, TEXT, TEXT, JSONB, BOOLEAN, BOOLEAN) FROM PUBLIC, anon, authenticated;

-- import_clients as in 20261227210449, with new clients made by client_import_new_client and a
-- join record for each row that joined a client the studio already had.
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
  v_own          JSONB;
  v_own_kept     INT := 0;
  v_own_different INT := 0;
  v_new          JSONB;
  v_join_id      UUID;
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
      -- What this row brought to a client the studio has, so it can be separated again.
      INSERT INTO client_import_joins (tenant_id, batch_id, person_id, row_details, how)
      VALUES (
        v_tenant_id, v_batch_id, v_existing_id, client_import_row_details(v_row),
        CASE WHEN NULLIF(v_row->>'person_id', '') IS NOT NULL THEN 'chosen' ELSE 'matched' END
      )
      -- The same row again keeps its first record (and batch).
      ON CONFLICT (person_id, row_key) DO UPDATE SET row_details = client_import_joins.row_details
      RETURNING id INTO v_join_id;
      PERFORM set_config('opalswift.client_import_join', v_join_id::text, true);
      v_shoots := v_shoots + client_import_add_shoots(v_tenant_id, v_batch_id, v_existing_id, v_row->'shoots');
      PERFORM set_config('opalswift.client_import_join', '', true);
      v_own := client_import_keep_own(v_tenant_id, v_batch_id, v_existing_id, v_row->'own');
      v_own_kept := v_own_kept + (v_own->>'kept')::int;
      v_own_different := v_own_different + (v_own->>'different')::int;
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

    v_new := client_import_new_client(v_tenant_id, v_batch_id, v_name, v_email, v_phone, v_row, v_photographer, v_families);
    v_person_id := (v_new->>'person_id')::uuid;
    v_students := v_students + (v_new->>'students')::int;

    v_shoots := v_shoots + client_import_add_shoots(v_tenant_id, v_batch_id, v_person_id, v_row->'shoots');
    v_own := client_import_keep_own(v_tenant_id, v_batch_id, v_person_id, v_row->'own');
    v_own_kept := v_own_kept + (v_own->>'kept')::int;
    v_own_different := v_own_different + (v_own->>'different')::int;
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
      'emails_added', v_emails_added, 'came_from', v_came_from, 'referred_by', v_referrals,
      'own_values', v_own_kept, 'own_different', v_own_different)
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
    'own_values', v_own_kept,
    'own_different', v_own_different,
    'shoot_links', v_links
  );
END;
$$;


-- Something has happened with the client since the import: keep them.
CREATE OR REPLACE FUNCTION client_import_client_in_use(p_tenant_id UUID, p_person_id UUID, p_batch_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_accounts UUID[];
  v_people   UUID[];
BEGIN
  SELECT coalesce(array_agg(a.id), '{}') INTO v_accounts
  FROM accounts a WHERE a.person_id = p_person_id AND a.tenant_id = p_tenant_id;
  SELECT coalesce(array_agg(DISTINCT p.id), '{}') INTO v_people
  FROM people p WHERE p.tenant_id = p_tenant_id AND (p.id = p_person_id OR p.account_id = ANY(v_accounts));
  RETURN EXISTS (SELECT 1 FROM user_profiles u WHERE u.person_id = ANY(v_people))
      OR EXISTS (SELECT 1 FROM account_members m
                 WHERE (m.account_id = ANY(v_accounts) OR m.person_id = ANY(v_people)) AND m.user_profile_id IS NOT NULL)
      -- A booking, class or project that the sheet didn't bring.
      OR EXISTS (SELECT 1 FROM engagements e
                 WHERE e.person_id = ANY(v_people)
                   AND NOT EXISTS (SELECT 1 FROM client_import_shoots s WHERE s.engagement_id = e.id AND s.batch_id = p_batch_id))
      OR EXISTS (SELECT 1 FROM imported_income i WHERE i.person_id = ANY(v_people));
END;
$$;

REVOKE ALL ON FUNCTION client_import_client_in_use(UUID, UUID, UUID) FROM PUBLIC, anon, authenticated;

-- A past project the sheet added, with nothing paid, asked for or ordered on it.
CREATE OR REPLACE FUNCTION client_import_drop_shoot(p_engagement_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM payments WHERE engagement_id = p_engagement_id)
     OR EXISTS (SELECT 1 FROM job_payment_requests WHERE engagement_id = p_engagement_id)
     OR EXISTS (SELECT 1 FROM job_photo_orders WHERE engagement_id = p_engagement_id)
     OR EXISTS (SELECT 1 FROM shop_orders WHERE engagement_id = p_engagement_id)
     OR EXISTS (SELECT 1 FROM quotes WHERE engagement_id = p_engagement_id)
     OR EXISTS (SELECT 1 FROM legal_acceptances WHERE engagement_id = p_engagement_id)
     OR EXISTS (SELECT 1 FROM billing_schedules WHERE engagement_id = p_engagement_id) THEN
    RETURN false;
  END IF;
  BEGIN
    UPDATE engagements SET scheduling_hold_id = NULL WHERE id = p_engagement_id;
    UPDATE scheduling_holds SET engagement_id = NULL WHERE engagement_id = p_engagement_id;
    DELETE FROM enrolment_resume_drafts WHERE engagement_id = p_engagement_id;
    DELETE FROM engagements WHERE id = p_engagement_id;
  EXCEPTION WHEN foreign_key_violation THEN
    RETURN false;
  END;
  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION client_import_drop_shoot(UUID) FROM PUBLIC, anon, authenticated;

-- Settings-free undo of one client import. Returns {removed, kept, shoots_removed, shoots_kept}.
CREATE OR REPLACE FUNCTION undo_client_import(p_batch_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tenant_id UUID := client_import_admin_tenant();
  v_batch     client_import_batches%ROWTYPE;
  v_person    UUID;
  v_res       JSONB;
  v_eng       UUID;
  v_removed   INT := 0;
  v_kept      INT := 0;
  v_s_removed INT := 0;
  v_s_kept    INT := 0;
BEGIN
  SELECT * INTO v_batch FROM client_import_batches WHERE id = p_batch_id AND tenant_id = v_tenant_id;
  IF v_batch.id IS NULL THEN
    RAISE EXCEPTION 'import not found';
  END IF;
  IF v_batch.undone_at IS NOT NULL THEN
    RETURN jsonb_build_object('removed', 0, 'kept', 0, 'shoots_removed', 0, 'shoots_kept', 0, 'already', true);
  END IF;

  -- Own column values and waiting values from this sheet, unless edited since (an edit clears batch_id).
  DELETE FROM client_own_value_differences WHERE batch_id = p_batch_id AND tenant_id = v_tenant_id;
  DELETE FROM client_own_values WHERE batch_id = p_batch_id AND tenant_id = v_tenant_id;

  -- The clients it added: the account holder or adult (their students go with their family).
  FOR v_person IN
    SELECT cp.person_id FROM client_import_people cp
    JOIN people p ON p.id = cp.person_id
    WHERE cp.batch_id = p_batch_id AND cp.tenant_id = v_tenant_id
      AND (p.account_id IS NULL OR EXISTS (SELECT 1 FROM accounts a WHERE a.id = p.account_id AND a.person_id = p.id))
  LOOP
    IF client_import_client_in_use(v_tenant_id, v_person, p_batch_id) THEN
      v_kept := v_kept + 1;
      CONTINUE;
    END IF;
    v_res := delete_client(v_person, true);
    IF (v_res->>'deleted')::boolean THEN
      v_removed := v_removed + 1;
    ELSE
      v_kept := v_kept + 1;
    END IF;
  END LOOP;

  -- Past projects it added to clients the studio had.
  FOR v_eng IN SELECT s.engagement_id FROM client_import_shoots s WHERE s.batch_id = p_batch_id AND s.tenant_id = v_tenant_id LOOP
    IF client_import_drop_shoot(v_eng) THEN
      v_s_removed := v_s_removed + 1;
    ELSE
      v_s_kept := v_s_kept + 1;
    END IF;
  END LOOP;

  DELETE FROM client_import_joins WHERE batch_id = p_batch_id AND tenant_id = v_tenant_id;
  UPDATE client_import_batches SET undone_at = now() WHERE id = p_batch_id;

  INSERT INTO audit_log (tenant_id, actor_id, action, entity_type, entity_id, after_state)
  VALUES (v_tenant_id, auth.uid(), 'DELETE', 'client_import_batches', p_batch_id,
    jsonb_build_object('removed', v_removed, 'kept', v_kept, 'shoots_removed', v_s_removed, 'shoots_kept', v_s_kept));

  RETURN jsonb_build_object('removed', v_removed, 'kept', v_kept, 'shoots_removed', v_s_removed, 'shoots_kept', v_s_kept);
END;
$$;

REVOKE ALL ON FUNCTION undo_client_import(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION undo_client_import(UUID) TO authenticated;

-- "Not the same person? Separate them again": a new client from the row, with
-- what the row brought. Never merges or deletes the client the studio had.
CREATE OR REPLACE FUNCTION separate_client_import_join(p_join_id UUID)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tenant_id    UUID := client_import_admin_tenant();
  v_join         client_import_joins%ROWTYPE;
  v_row          JSONB;
  v_photographer BOOLEAN;
  v_families     BOOLEAN;
  v_name         TEXT;
  v_email        TEXT;
  v_phone        TEXT;
  v_new          UUID;
  v_item         JSONB;
  v_column_id    UUID;
  v_value        TEXT;
  v_client       RECORD;
BEGIN
  SELECT * INTO v_join FROM client_import_joins WHERE id = p_join_id AND tenant_id = v_tenant_id;
  IF v_join.id IS NULL THEN
    RAISE EXCEPTION 'row not found';
  END IF;
  v_row := v_join.row_details;

  SELECT t.skin = 'photographer', t.family_accounts AND coalesce(t.skin, '') <> 'photographer'
  INTO v_photographer, v_families
  FROM tenants t WHERE t.id = v_tenant_id;

  v_name := left(NULLIF(trim(coalesce(v_row->>'name', '')), ''), 200);
  IF v_name IS NULL THEN
    RAISE EXCEPTION 'row has no name';
  END IF;
  -- The row's email or phone only if no other client uses it (they are why the
  -- two were joined, and stay with the client the studio had).
  v_email := NULLIF(lower(trim(coalesce(v_row->>'email', ''))), '');
  IF v_email IS NOT NULL AND (v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'
     OR EXISTS (SELECT 1 FROM people o WHERE o.tenant_id = v_tenant_id AND lower(o.email) = v_email)) THEN
    v_email := NULL;
  END IF;
  v_phone := left(NULLIF(trim(coalesce(v_row->>'phone', '')), ''), 40);
  IF v_phone IS NOT NULL AND EXISTS (SELECT 1 FROM client_import_find_client(v_tenant_id, NULL, v_phone) f WHERE f.person_id IS NOT NULL) THEN
    v_phone := NULL;
  END IF;

  v_new := (client_import_new_client(v_tenant_id, v_join.batch_id, v_name, v_email, v_phone, v_row, v_photographer, v_families)->>'person_id')::uuid;
  PERFORM client_import_set_came_from(v_tenant_id, v_new, v_row);

  -- The row's past projects move to the new client.
  IF EXISTS (SELECT 1 FROM client_import_shoots s WHERE s.join_id = v_join.id) THEN
    SELECT * INTO v_client FROM job_resolve_client(v_tenant_id, v_new, NULL, NULL, NULL);
    UPDATE engagements e
    SET person_id = v_client.person_id, updated_at = now()
    FROM client_import_shoots s
    WHERE s.join_id = v_join.id AND s.engagement_id = e.id;
  END IF;

  -- The row's own column values: taken from the client the studio had where a sheet
  -- put that value there (an edit by the studio clears batch_id), waiting values
  -- like it cleared, and kept on the new client.
  IF jsonb_typeof(v_row->'own') = 'array' THEN
    FOR v_item IN SELECT value FROM jsonb_array_elements(v_row->'own') LOOP
      CONTINUE WHEN jsonb_typeof(v_item) <> 'object';
      v_value := left(NULLIF(btrim(coalesce(v_item->>'value', '')), ''), 2000);
      CONTINUE WHEN v_value IS NULL;
      SELECT c.id INTO v_column_id FROM own_columns c
      WHERE c.tenant_id = v_tenant_id AND c.kind = 'client' AND own_column_key(c.name) = own_column_key(v_item->>'label');
      CONTINUE WHEN v_column_id IS NULL;
      DELETE FROM client_own_values
      WHERE person_id = v_join.person_id AND column_id = v_column_id AND batch_id IS NOT NULL
        AND own_column_key(value) = own_column_key(v_value);
      DELETE FROM client_own_value_differences
      WHERE person_id = v_join.person_id AND column_id = v_column_id AND own_column_key(value) = own_column_key(v_value);
      PERFORM own_value_keep(v_tenant_id, v_new, v_column_id, v_value, v_join.batch_id);
    END LOOP;
  END IF;

  DELETE FROM client_import_joins WHERE id = v_join.id;

  INSERT INTO audit_log (tenant_id, actor_id, action, entity_type, entity_id, after_state)
  VALUES (v_tenant_id, auth.uid(), 'INSERT', 'people', v_new,
    jsonb_build_object('separated_from', v_join.person_id, 'batch_id', v_join.batch_id));

  RETURN v_new;
END;
$$;

REVOKE ALL ON FUNCTION separate_client_import_join(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION separate_client_import_join(UUID) TO authenticated;
