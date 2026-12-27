-- Undo a client import, and "Separate them again" (Magic import step 4). Runs after
-- 10_client_import_test.sql (ids, act_as) and 30_own_columns_test.sql.
DO $$
DECLARE
  v ids%ROWTYPE;
  v_res jsonb;
  v_batch uuid;
  v_existing uuid;
  v_join client_import_joins%ROWTYPE;
  v_new uuid;
  v_n int;
BEGIN
  SELECT * INTO v FROM ids;
  PERFORM pg_temp.act_as(v.lens_admin);
  SELECT id INTO v_existing FROM people WHERE email = 'existing@example.test';

  -- 1. A row that joins a client the studio has is recorded, with its project.
  v_res := import_clients('joins.csv', NULL, '{}', jsonb_build_array(
    jsonb_build_object('name', 'Rena Stern', 'email', 'existing@example.test', 'phone', '',
      'shoots', jsonb_build_array(jsonb_build_object('name', 'Family shoot', 'date', '2026-03-01')),
      'own', jsonb_build_array(jsonb_build_object('label', 'Pet', 'value', 'Cat')))));
  v_batch := (v_res->>'batch_id')::uuid;
  SELECT * INTO v_join FROM client_import_joins WHERE batch_id = v_batch;
  IF v_join.id IS NULL OR v_join.person_id <> v_existing OR v_join.how <> 'matched' THEN
    RAISE EXCEPTION 'FAIL join not recorded: %', v_join;
  END IF;
  IF (SELECT count(*) FROM client_import_shoots WHERE join_id = v_join.id) <> 1 THEN
    RAISE EXCEPTION 'FAIL the row''s project should point at its join';
  END IF;
  IF current_setting('opalswift.client_import_join', true) <> '' THEN
    RAISE EXCEPTION 'FAIL join setting left behind';
  END IF;
  -- The same row again is the same record.
  PERFORM import_clients('joins.csv', NULL, '{}', jsonb_build_array(
    jsonb_build_object('name', 'Rena Stern', 'email', 'existing@example.test')));
  IF (SELECT count(*) FROM client_import_joins WHERE person_id = v_existing AND row_details->>'name' = 'Rena Stern') <> 1 THEN
    RAISE EXCEPTION 'FAIL the same row joined twice';
  END IF;
  SELECT * INTO v_join FROM client_import_joins WHERE person_id = v_existing AND row_details->>'name' = 'Rena Stern';
  RAISE NOTICE 'ok  a row that joined a client is recorded once, with its project';

  -- 2. Separate them again: a new client with the row's project and own value; the
  -- client the studio had keeps their email and loses only what the row brought.
  v_new := separate_client_import_join(v_join.id);
  IF (SELECT name FROM people WHERE id = v_new) <> 'Rena Stern' OR (SELECT email FROM people WHERE id = v_new) IS NOT NULL THEN
    RAISE EXCEPTION 'FAIL the new client (email in use stays with the client the studio had)';
  END IF;
  IF (SELECT email FROM people WHERE id = v_existing) <> 'existing@example.test' THEN
    RAISE EXCEPTION 'FAIL the client the studio had changed';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM engagements e JOIN client_import_shoots s ON s.engagement_id = e.id
                 WHERE e.person_id = v_new) THEN
    RAISE EXCEPTION 'FAIL the row''s project should move to the new client';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM client_own_values cv JOIN own_columns c ON c.id = cv.column_id
                 WHERE cv.person_id = v_new AND c.name = 'Pet' AND cv.value = 'Cat')
     OR EXISTS (SELECT 1 FROM client_own_values cv JOIN own_columns c ON c.id = cv.column_id
                WHERE cv.person_id = v_existing AND c.name = 'Pet') THEN
    RAISE EXCEPTION 'FAIL the row''s own value should move to the new client';
  END IF;
  IF EXISTS (SELECT 1 FROM client_import_joins WHERE id = v_join.id) THEN
    RAISE EXCEPTION 'FAIL the join record should go';
  END IF;
  RAISE NOTICE 'ok  separating makes a new client with what the row brought';

  -- 3. Undo: new clients go, unless something happened with them since; projects it
  -- added to clients the studio had go too; doing it twice is harmless.
  v_res := import_clients('undo.csv', NULL, '{}', jsonb_build_array(
    jsonb_build_object('name', 'Talo Gold', 'email', 'talo@example.test',
      'own', jsonb_build_array(jsonb_build_object('label', 'Pet', 'value', 'Dog'))),
    jsonb_build_object('name', 'Wenna Quill', 'email', 'wenna@example.test'),
    jsonb_build_object('name', 'Existing Client', 'email', 'existing@example.test',
      'shoots', jsonb_build_array(jsonb_build_object('name', 'Family shoot', 'date', '2026-02-02')))));
  v_batch := (v_res->>'batch_id')::uuid;
  -- Wenna signs in: kept.
  INSERT INTO auth.users (id, email) VALUES ('00000000-0000-4000-8000-00000000e001', 'ci-wenna@example.test');
  INSERT INTO user_profiles (id, tenant_id, role, email, person_id)
  SELECT '00000000-0000-4000-8000-00000000e001', v.lens, ARRAY['parent'], 'ci-wenna@example.test',
         (SELECT id FROM people WHERE email = 'wenna@example.test');
  SELECT count(*) INTO v_n FROM engagements e JOIN client_import_shoots s ON s.engagement_id = e.id
  WHERE s.batch_id = v_batch AND e.person_id = v_existing;
  IF v_n <> 1 THEN
    RAISE EXCEPTION 'FAIL expected the project on the client the studio had, got %', v_n;
  END IF;

  v_res := undo_client_import(v_batch);
  IF (v_res->>'removed')::int <> 1 OR (v_res->>'kept')::int <> 1 OR (v_res->>'shoots_removed')::int <> 1 THEN
    RAISE EXCEPTION 'FAIL undo: %', v_res;
  END IF;
  IF EXISTS (SELECT 1 FROM people WHERE email = 'talo@example.test')
     OR NOT EXISTS (SELECT 1 FROM people WHERE email = 'wenna@example.test')
     OR NOT EXISTS (SELECT 1 FROM people WHERE id = v_existing) THEN
    RAISE EXCEPTION 'FAIL who undo removed';
  END IF;
  IF (SELECT undone_at FROM client_import_batches WHERE id = v_batch) IS NULL
     OR NOT (undo_client_import(v_batch)->>'already')::boolean THEN
    RAISE EXCEPTION 'FAIL undo twice';
  END IF;
  RAISE NOTICE 'ok  undo removes what the import added, keeps clients in use since';

  -- 4. Another studio can't undo or separate this studio's import.
  PERFORM pg_temp.act_as(v.other_admin);
  IF pg_temp.error_of(format('SELECT undo_client_import(%L)', v_batch)) IS NULL THEN
    RAISE EXCEPTION 'FAIL another studio undid it';
  END IF;
  RAISE NOTICE 'ok  only the studio itself can undo its import';
END;
$$;
