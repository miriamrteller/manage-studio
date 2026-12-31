-- Delete a student and, when ticked, their parent too (owner yes, 31 Dec 2026). Runs after
-- 10_client_import_test.sql (ids, act_as). Made-up people only.
DO $$
DECLARE
  v ids%ROWTYPE;
  v_res jsonb;
  v_parent uuid;
  v_child uuid;
  v_account uuid;
  v_other uuid;
BEGIN
  SELECT * INTO v FROM ids;
  PERFORM pg_temp.act_as(v.ballet_admin);

  -- A parent with one student.
  PERFORM import_clients('one.csv', NULL, '{}', jsonb_build_array(
    jsonb_build_object('name', 'Test Parent50', 'email', 'parent50@journeys.test',
      'students', jsonb_build_array(jsonb_build_object('name', 'Test Child50')))));
  SELECT id INTO v_parent FROM people WHERE tenant_id = v.ballet AND email = 'parent50@journeys.test';
  SELECT id, account_id INTO v_child, v_account FROM people WHERE tenant_id = v.ballet AND name = 'Test Child50';

  -- 1. The check names the parent who would be left with nothing, and deletes nothing.
  v_res := delete_client(v_child, false);
  IF v_res->>'parent_name' IS DISTINCT FROM 'Test Parent50' OR (v_res->>'deleted')::boolean THEN
    RAISE EXCEPTION 'FAIL check should name the parent: %', v_res;
  END IF;

  -- 2. With the tick: student, parent and their family account go together.
  v_res := delete_client(v_child, true, true);
  IF NOT (v_res->>'deleted')::boolean OR (v_res->>'people')::int <> 2 THEN
    RAISE EXCEPTION 'FAIL delete with parent: %', v_res;
  END IF;
  IF EXISTS (SELECT 1 FROM people WHERE id IN (v_child, v_parent))
     OR EXISTS (SELECT 1 FROM accounts WHERE id = v_account) THEN
    RAISE EXCEPTION 'FAIL student, parent and family should all be gone';
  END IF;
  RAISE NOTICE 'ok  deleting a student can take their parent and family with them, in one go';

  -- 3. A parent with another student is never offered, and the tick deletes only the student.
  PERFORM import_clients('two.csv', NULL, '{}', jsonb_build_array(
    jsonb_build_object('name', 'Test Parent51', 'email', 'parent51@journeys.test',
      'students', jsonb_build_array(jsonb_build_object('name', 'Test Child51a'),
                                    jsonb_build_object('name', 'Test Child51b')))));
  SELECT id INTO v_parent FROM people WHERE tenant_id = v.ballet AND email = 'parent51@journeys.test';
  SELECT id INTO v_child FROM people WHERE tenant_id = v.ballet AND name = 'Test Child51a';
  SELECT id INTO v_other FROM people WHERE tenant_id = v.ballet AND name = 'Test Child51b';
  IF delete_client(v_child, false)->>'parent_name' IS NOT NULL THEN
    RAISE EXCEPTION 'FAIL a parent with another student should not be offered';
  END IF;
  v_res := delete_client(v_child, true, true);
  IF NOT (v_res->>'deleted')::boolean
     OR NOT EXISTS (SELECT 1 FROM people WHERE id = v_parent)
     OR NOT EXISTS (SELECT 1 FROM people WHERE id = v_other) THEN
    RAISE EXCEPTION 'FAIL the parent and their other student must stay: %', v_res;
  END IF;

  -- 4. A parent's payment keeps everything when ticked; the student alone can still go.
  v_child := v_other;
  SELECT account_id INTO v_account FROM people WHERE id = v_child;
  INSERT INTO payments (tenant_id, account_id, pretax_amount_minor, total_amount_minor)
  VALUES (v.ballet, v_account, 1000, 1000);
  IF delete_client(v_child, false, true)->>'can_delete' <> 'false' THEN
    RAISE EXCEPTION 'FAIL the parent''s payment should keep everything';
  END IF;
  v_res := delete_client(v_child, true, true);
  IF (v_res->>'deleted')::boolean OR NOT EXISTS (SELECT 1 FROM people WHERE id = v_parent) THEN
    RAISE EXCEPTION 'FAIL nothing may go while the parent has a payment: %', v_res;
  END IF;
  RAISE NOTICE 'ok  a parent with another student or a payment is kept';

  -- 5. A parent with a login, or in another family, is never offered.
  PERFORM import_clients('three.csv', NULL, '{}', jsonb_build_array(
    jsonb_build_object('name', 'Test Parent52', 'email', 'parent52@journeys.test',
      'students', jsonb_build_array(jsonb_build_object('name', 'Test Child52')))));
  SELECT id INTO v_parent FROM people WHERE tenant_id = v.ballet AND email = 'parent52@journeys.test';
  SELECT id INTO v_child FROM people WHERE tenant_id = v.ballet AND name = 'Test Child52';
  IF delete_client(v_child, false)->>'parent_name' IS DISTINCT FROM 'Test Parent52' THEN
    RAISE EXCEPTION 'FAIL setup: parent should be offered before the login';
  END IF;
  UPDATE people SET user_profile_id = v.ballet_admin WHERE id = v_parent;
  IF delete_client(v_child, false)->>'parent_name' IS NOT NULL THEN
    RAISE EXCEPTION 'FAIL a parent whose record has a login should not be offered';
  END IF;
  UPDATE people SET user_profile_id = NULL WHERE id = v_parent;
  UPDATE account_members SET user_profile_id = v.ballet_admin
  WHERE person_id = v_parent AND role = 'account_holder';
  IF delete_client(v_child, false)->>'parent_name' IS NOT NULL THEN
    RAISE EXCEPTION 'FAIL a parent who signs in to their family should not be offered';
  END IF;
  UPDATE account_members SET user_profile_id = NULL WHERE person_id = v_parent;
  UPDATE user_profiles SET person_id = v_parent WHERE id = v.ballet_admin;
  IF delete_client(v_child, false)->>'parent_name' IS NOT NULL THEN
    RAISE EXCEPTION 'FAIL a parent with a login should not be offered';
  END IF;
  v_res := delete_client(v_child, true, true);
  IF NOT EXISTS (SELECT 1 FROM people WHERE id = v_parent) THEN
    RAISE EXCEPTION 'FAIL a parent with a login was deleted: %', v_res;
  END IF;
  UPDATE user_profiles SET person_id = NULL WHERE id = v.ballet_admin;

  PERFORM import_clients('four.csv', NULL, '{}', jsonb_build_array(
    jsonb_build_object('name', 'Test Parent53', 'email', 'parent53@journeys.test',
      'students', jsonb_build_array(jsonb_build_object('name', 'Test Child53')))));
  SELECT id INTO v_parent FROM people WHERE tenant_id = v.ballet AND email = 'parent53@journeys.test';
  SELECT id INTO v_child FROM people WHERE tenant_id = v.ballet AND name = 'Test Child53';
  SELECT account_id INTO v_account FROM people WHERE id = v_other;
  INSERT INTO account_members (tenant_id, account_id, person_id, role)
  VALUES (v.ballet, v_account, v_parent, 'account_holder');
  IF delete_client(v_child, false)->>'parent_name' IS NOT NULL THEN
    RAISE EXCEPTION 'FAIL a parent in another family should not be offered';
  END IF;
  v_res := delete_client(v_child, true, true);
  IF NOT EXISTS (SELECT 1 FROM account_members WHERE person_id = v_parent AND account_id = v_account) THEN
    RAISE EXCEPTION 'FAIL the parent lost their place in another family: %', v_res;
  END IF;
  RAISE NOTICE 'ok  a parent with a login or in another family is kept';

  -- 6. Another studio can't reach them.
  PERFORM pg_temp.act_as(v.other_admin);
  IF pg_temp.error_of(format('SELECT delete_client(%L, true, true)', v_child)) IS NULL THEN
    RAISE EXCEPTION 'FAIL another studio deleted a client';
  END IF;
  RAISE NOTICE 'ok  another studio can''t delete them';
END $$;
