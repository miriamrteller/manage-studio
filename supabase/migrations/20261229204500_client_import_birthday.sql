-- Birthday emails for every studio (owner yes, 29 Dec 2026): the client import reads a client's
-- own birthday ("Birthday" / "Date of birth" column) at every studio, not only a pupil's at
-- family studios. New clients get it; a client the studio already has gets it only when they
-- have none. client_import_new_client and import_clients as in 20261228000428, with that added.

-- A row's own birthday (date_of_birth), or null when missing, not a date, in the future or
-- before 1900 (as for students).
CREATE OR REPLACE FUNCTION client_import_birthday(p_row JSONB)
RETURNS DATE
LANGUAGE plpgsql
STABLE
SET search_path = public
AS $$
DECLARE
  v_dob DATE;
BEGIN
  BEGIN
    v_dob := NULLIF(trim(coalesce(p_row->>'date_of_birth', '')), '')::date;
  EXCEPTION WHEN others THEN
    RETURN NULL;
  END;
  IF v_dob IS NOT NULL AND (v_dob > current_date OR v_dob < DATE '1900-01-01') THEN
    RETURN NULL;
  END IF;
  RETURN v_dob;
END;
$$;

REVOKE ALL ON FUNCTION client_import_birthday(JSONB) FROM PUBLIC, anon, authenticated;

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
      INSERT INTO people (tenant_id, name, email, date_of_birth, status)
      VALUES (v_tenant_id, v_name, v_email, client_import_birthday(v_row), 'active')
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
      INSERT INTO people (tenant_id, name, email, emergency_contact_phone, date_of_birth, status)
      VALUES (v_tenant_id, v_name, v_email, v_phone, client_import_birthday(v_row), 'active')
      RETURNING id INTO v_person_id;
      INSERT INTO client_import_people (person_id, tenant_id, batch_id)
      VALUES (v_person_id, v_tenant_id, v_batch_id);
    END IF;


  RETURN jsonb_build_object('person_id', v_person_id, 'students', v_students);
END;
$$;

REVOKE ALL ON FUNCTION client_import_new_client(UUID, UUID, TEXT, TEXT, TEXT, JSONB, BOOLEAN, BOOLEAN) FROM PUBLIC, anon, authenticated;

-- import_clients:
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
      -- The client has no birthday yet and this row has one: keep it (29 Dec 2026), so a
      -- sheet of birthdays can be imported over the clients a studio already has.
      UPDATE people p SET date_of_birth = client_import_birthday(v_row), updated_at = now()
      WHERE p.id = v_existing_id AND p.date_of_birth IS NULL AND client_import_birthday(v_row) IS NOT NULL;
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
