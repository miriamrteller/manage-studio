-- =============================================================================
-- The studio's own columns (owner, 24 Dec 2026, Magic import plan step 4)
--
-- "always offer the col option to remain as it's called, so the admin can have
-- all their spreadsheets just relocated to OpalSwift and not have to start again"
--
-- A client sheet's column OpalSwift doesn't know is kept under the studio's own
-- name ("Keep as X"). It shows on the client's page and can be renamed, hidden,
-- joined with another or deleted in Settings > Your columns.
--
-- * own_columns: one row per column name per studio (matched without case or
--   extra spaces, so a later sheet with the same column fills the same one).
--   Admins only by default; teachers only when the studio allows it and the
--   column isn't private; clients never. A name that looks private (health,
--   ID number, bank ...) starts as private (own_column_looks_private).
-- * client_own_values: one value per client per column.
-- * client_own_value_differences: a later sheet with a different value never
--   overwrites: the sheet's value waits here for the studio to choose.
-- * import_clients takes own: [{label, value}] per client and keeps them via
--   client_import_keep_own (only blanks are filled).
-- * own_columns_join(keep, merge): one column from two, the same way.
--
-- ADDITIVE: new tables and functions; import_clients redefined with the same
-- signature.
-- =============================================================================

CREATE OR REPLACE FUNCTION own_column_key(p_name TEXT)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  SELECT lower(regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g'));
$$;

COMMENT ON FUNCTION own_column_key(TEXT) IS
  'How own column names are matched: no case, no extra spaces. "Shoe size" = " shoe  SIZE ".';

-- One place for "this column sounds private": it then starts admins only, and
-- teachers can't be allowed to see it.
CREATE OR REPLACE FUNCTION own_column_looks_private(p_name TEXT)
RETURNS BOOLEAN
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  SELECT own_column_key(p_name) ~ (
    'health|medic|allerg|diagnos|illness|disab|injur|condition|pregnan|'
    || 'religio|ethnic|sexual|criminal|passport|identity|id number|id no|national id|'
    || '^id$|^t\.?z$|teudat|ssn|social security|bank|account number|card number|credit card|iban|'
    || 'בריאות|רפוא|אלרג|מחל|תרופ|נכות|הריון|פציע|דתי|תעודת זהות|ת\.?ז|ת"ז|דרכון|בנק|חשבון|אשראי'
  );
$$;

COMMENT ON FUNCTION own_column_looks_private(TEXT) IS
  'True when an own column name sounds private (health, ID, bank ...). Such a column starts private: admins only, never teachers.';

CREATE TABLE IF NOT EXISTS own_columns (
  id               UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id        UUID        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  kind             TEXT        NOT NULL DEFAULT 'client',
  name             TEXT        NOT NULL,
  hidden           BOOLEAN     NOT NULL DEFAULT false,
  private          BOOLEAN     NOT NULL DEFAULT false,
  teachers_can_see BOOLEAN     NOT NULL DEFAULT false,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT own_columns_kind CHECK (kind IN ('client')),
  CONSTRAINT own_columns_name_length CHECK (char_length(btrim(name)) BETWEEN 1 AND 100),
  CONSTRAINT own_columns_private_not_teachers CHECK (NOT (private AND teachers_can_see))
);

COMMENT ON TABLE own_columns IS
  'A studio''s own columns, kept from its sheets under its own names (owner, 24 Dec 2026). Admins only; teachers when allowed and not private; clients never.';

CREATE UNIQUE INDEX IF NOT EXISTS own_columns_tenant_name
  ON own_columns (tenant_id, kind, own_column_key(name));

CREATE TABLE IF NOT EXISTS client_own_values (
  person_id   UUID        NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  column_id   UUID        NOT NULL REFERENCES own_columns(id) ON DELETE CASCADE,
  tenant_id   UUID        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  value       TEXT        NOT NULL,
  batch_id    UUID        REFERENCES client_import_batches(id) ON DELETE SET NULL,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (person_id, column_id),
  CONSTRAINT client_own_values_length CHECK (char_length(btrim(value)) BETWEEN 1 AND 2000)
);

CREATE INDEX IF NOT EXISTS client_own_values_column ON client_own_values (column_id);
CREATE INDEX IF NOT EXISTS client_own_values_tenant ON client_own_values (tenant_id);

COMMENT ON TABLE client_own_values IS
  'A client''s value in one of the studio''s own columns.';

CREATE TABLE IF NOT EXISTS client_own_value_differences (
  id          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  person_id   UUID        NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  column_id   UUID        NOT NULL REFERENCES own_columns(id) ON DELETE CASCADE,
  tenant_id   UUID        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  value       TEXT        NOT NULL,
  batch_id    UUID        REFERENCES client_import_batches(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT client_own_value_differences_length CHECK (char_length(btrim(value)) BETWEEN 1 AND 2000)
);

CREATE UNIQUE INDEX IF NOT EXISTS client_own_value_differences_once
  ON client_own_value_differences (person_id, column_id, value);
CREATE INDEX IF NOT EXISTS client_own_value_differences_tenant ON client_own_value_differences (tenant_id);
CREATE INDEX IF NOT EXISTS client_own_value_differences_column ON client_own_value_differences (column_id);

COMMENT ON TABLE client_own_value_differences IS
  'A later sheet''s different value for a client''s own column. Never overwrites: waits for the studio to choose.';

-- A value and its column, and a difference and its column, belong to the same
-- studio as the client.
CREATE OR REPLACE FUNCTION own_value_same_studio()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM people p WHERE p.id = NEW.person_id AND p.tenant_id = NEW.tenant_id)
     OR NOT EXISTS (SELECT 1 FROM own_columns c WHERE c.id = NEW.column_id AND c.tenant_id = NEW.tenant_id) THEN
    RAISE EXCEPTION 'client and column must belong to the same studio';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS client_own_values_same_studio ON client_own_values;
CREATE TRIGGER client_own_values_same_studio
  BEFORE INSERT OR UPDATE OF person_id, column_id, tenant_id ON client_own_values
  FOR EACH ROW EXECUTE FUNCTION own_value_same_studio();
DROP TRIGGER IF EXISTS client_own_value_differences_same_studio ON client_own_value_differences;
CREATE TRIGGER client_own_value_differences_same_studio
  BEFORE INSERT OR UPDATE OF person_id, column_id, tenant_id ON client_own_value_differences
  FOR EACH ROW EXECUTE FUNCTION own_value_same_studio();

-- RLS: admins manage; teachers read what the studio lets them; clients never.
ALTER TABLE own_columns ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS own_columns_super_admin ON own_columns;
CREATE POLICY own_columns_super_admin ON own_columns FOR ALL USING (is_super_admin());
DROP POLICY IF EXISTS own_columns_admin_manage ON own_columns;
CREATE POLICY own_columns_admin_manage ON own_columns FOR ALL
  USING (tenant_id = (SELECT get_my_tenant_id()) AND (SELECT is_my_studio_admin()))
  WITH CHECK (tenant_id = (SELECT get_my_tenant_id()) AND (SELECT is_my_studio_admin()));
DROP POLICY IF EXISTS own_columns_teachers_read ON own_columns;
CREATE POLICY own_columns_teachers_read ON own_columns FOR SELECT
  USING (
    tenant_id = (SELECT get_my_tenant_id()) AND teachers_can_see AND NOT private AND NOT hidden
    AND EXISTS (SELECT 1 FROM user_profiles u WHERE u.id = (SELECT auth.uid()) AND 'staff' = ANY(u.role))
  );
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE own_columns TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE own_columns TO service_role;

ALTER TABLE client_own_values ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS client_own_values_super_admin ON client_own_values;
CREATE POLICY client_own_values_super_admin ON client_own_values FOR ALL USING (is_super_admin());
DROP POLICY IF EXISTS client_own_values_admin_manage ON client_own_values;
CREATE POLICY client_own_values_admin_manage ON client_own_values FOR ALL
  USING (tenant_id = (SELECT get_my_tenant_id()) AND (SELECT is_my_studio_admin()))
  WITH CHECK (tenant_id = (SELECT get_my_tenant_id()) AND (SELECT is_my_studio_admin()));
DROP POLICY IF EXISTS client_own_values_teachers_read ON client_own_values;
CREATE POLICY client_own_values_teachers_read ON client_own_values FOR SELECT
  USING (
    tenant_id = (SELECT get_my_tenant_id())
    AND EXISTS (
      SELECT 1 FROM own_columns c
      WHERE c.id = column_id AND c.teachers_can_see AND NOT c.private AND NOT c.hidden
    )
    AND EXISTS (SELECT 1 FROM user_profiles u WHERE u.id = (SELECT auth.uid()) AND 'staff' = ANY(u.role))
  );
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE client_own_values TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE client_own_values TO service_role;

ALTER TABLE client_own_value_differences ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS client_own_value_differences_super_admin ON client_own_value_differences;
CREATE POLICY client_own_value_differences_super_admin ON client_own_value_differences FOR ALL USING (is_super_admin());
DROP POLICY IF EXISTS client_own_value_differences_admin_manage ON client_own_value_differences;
CREATE POLICY client_own_value_differences_admin_manage ON client_own_value_differences FOR ALL
  USING (tenant_id = (SELECT get_my_tenant_id()) AND (SELECT is_my_studio_admin()))
  WITH CHECK (tenant_id = (SELECT get_my_tenant_id()) AND (SELECT is_my_studio_admin()));
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE client_own_value_differences TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE client_own_value_differences TO service_role;

-- Keep one value in a column: fill a blank, ignore the same value, and put a
-- different one on the check list. Returns 'kept', 'same' or 'different'.
-- Shared by the import and by joining two columns.
CREATE OR REPLACE FUNCTION own_value_keep(
  p_tenant_id UUID, p_person_id UUID, p_column_id UUID, p_value TEXT, p_batch_id UUID
)
RETURNS TEXT
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_value TEXT := left(NULLIF(btrim(coalesce(p_value, '')), ''), 2000);
  v_have  TEXT;
BEGIN
  IF v_value IS NULL THEN
    RETURN 'same';
  END IF;
  SELECT v.value INTO v_have FROM client_own_values v
  WHERE v.person_id = p_person_id AND v.column_id = p_column_id;
  IF NOT FOUND THEN
    INSERT INTO client_own_values (person_id, column_id, tenant_id, value, batch_id)
    VALUES (p_person_id, p_column_id, p_tenant_id, v_value, p_batch_id);
    RETURN 'kept';
  END IF;
  IF own_column_key(v_have) = own_column_key(v_value) THEN
    RETURN 'same';
  END IF;
  INSERT INTO client_own_value_differences (person_id, column_id, tenant_id, value, batch_id)
  VALUES (p_person_id, p_column_id, p_tenant_id, v_value, p_batch_id)
  ON CONFLICT (person_id, column_id, value) DO NOTHING;
  RETURN 'different';
END;
$$;

REVOKE ALL ON FUNCTION own_value_keep(UUID, UUID, UUID, TEXT, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION own_value_keep(UUID, UUID, UUID, TEXT, UUID) TO authenticated, service_role;

-- The import's part: [{label, value}] for one client. Columns are found by name
-- (own_column_key) or made. Returns {kept, different}.
CREATE OR REPLACE FUNCTION client_import_keep_own(
  p_tenant_id UUID, p_batch_id UUID, p_person_id UUID, p_own JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_item      JSONB;
  v_label     TEXT;
  v_column_id UUID;
  v_result    TEXT;
  v_kept      INT := 0;
  v_different INT := 0;
BEGIN
  IF p_own IS NULL OR jsonb_typeof(p_own) <> 'array' THEN
    RETURN jsonb_build_object('kept', 0, 'different', 0);
  END IF;
  FOR v_item IN SELECT value FROM jsonb_array_elements(p_own) LOOP
    CONTINUE WHEN jsonb_typeof(v_item) <> 'object';
    v_label := left(NULLIF(regexp_replace(btrim(coalesce(v_item->>'label', '')), '\s+', ' ', 'g'), ''), 100);
    CONTINUE WHEN v_label IS NULL OR NULLIF(btrim(coalesce(v_item->>'value', '')), '') IS NULL;
    SELECT c.id INTO v_column_id FROM own_columns c
    WHERE c.tenant_id = p_tenant_id AND c.kind = 'client' AND own_column_key(c.name) = own_column_key(v_label);
    IF v_column_id IS NULL THEN
      INSERT INTO own_columns (tenant_id, kind, name, private)
      VALUES (p_tenant_id, 'client', v_label, own_column_looks_private(v_label))
      ON CONFLICT (tenant_id, kind, own_column_key(name)) DO NOTHING
      RETURNING id INTO v_column_id;
      IF v_column_id IS NULL THEN
        SELECT c.id INTO v_column_id FROM own_columns c
        WHERE c.tenant_id = p_tenant_id AND c.kind = 'client' AND own_column_key(c.name) = own_column_key(v_label);
      END IF;
    END IF;
    v_result := own_value_keep(p_tenant_id, p_person_id, v_column_id, v_item->>'value', p_batch_id);
    IF v_result = 'kept' THEN
      v_kept := v_kept + 1;
    ELSIF v_result = 'different' THEN
      v_different := v_different + 1;
    END IF;
  END LOOP;
  RETURN jsonb_build_object('kept', v_kept, 'different', v_different);
END;
$$;

REVOKE ALL ON FUNCTION client_import_keep_own(UUID, UUID, UUID, JSONB) FROM PUBLIC, anon, authenticated;

-- Settings > Your columns > Join: the second column's values move into the first
-- (blanks filled, different values on the check list), then it goes. Runs as the
-- caller, so RLS keeps it to the admin's own studio.
CREATE OR REPLACE FUNCTION own_columns_join(p_keep UUID, p_merge UUID)
RETURNS JSONB
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_keep      own_columns%ROWTYPE;
  v_merge     own_columns%ROWTYPE;
  v_row       RECORD;
  v_result    TEXT;
  v_moved     INT := 0;
  v_different INT := 0;
BEGIN
  IF p_keep = p_merge THEN
    RAISE EXCEPTION 'choose two different columns';
  END IF;
  SELECT * INTO v_keep FROM own_columns WHERE id = p_keep;
  SELECT * INTO v_merge FROM own_columns WHERE id = p_merge;
  IF v_keep.id IS NULL OR v_merge.id IS NULL OR v_keep.tenant_id <> v_merge.tenant_id OR v_keep.kind <> v_merge.kind THEN
    RAISE EXCEPTION 'column not found';
  END IF;
  FOR v_row IN
    SELECT person_id, value, batch_id FROM client_own_values WHERE column_id = p_merge
    UNION ALL
    SELECT person_id, value, batch_id FROM client_own_value_differences WHERE column_id = p_merge
  LOOP
    v_result := own_value_keep(v_keep.tenant_id, v_row.person_id, p_keep, v_row.value, v_row.batch_id);
    IF v_result = 'kept' THEN
      v_moved := v_moved + 1;
    ELSIF v_result = 'different' THEN
      v_different := v_different + 1;
    END IF;
  END LOOP;
  -- Private wins: joining a private column keeps the result private.
  IF v_merge.private AND NOT v_keep.private THEN
    UPDATE own_columns SET private = true, teachers_can_see = false, updated_at = now() WHERE id = p_keep;
  END IF;
  DELETE FROM own_columns WHERE id = p_merge;
  RETURN jsonb_build_object('moved', v_moved, 'different', v_different);
END;
$$;

REVOKE ALL ON FUNCTION own_columns_join(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION own_columns_join(UUID, UUID) TO authenticated, service_role;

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
