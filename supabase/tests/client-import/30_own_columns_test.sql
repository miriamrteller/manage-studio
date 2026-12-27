-- The studio's own columns (Magic import step 4): kept from the sheet under the
-- studio's names, matched by name, only blanks filled, different values waiting,
-- joining two columns, and who can see them. Runs after 10_client_import_test.sql.
ALTER TABLE ids ADD COLUMN teacher uuid DEFAULT gen_random_uuid();
INSERT INTO auth.users (id, email) SELECT teacher, 'ci-teacher@example.test' FROM ids;
INSERT INTO user_profiles (id, tenant_id, role, email)
SELECT teacher, lens, ARRAY['staff'], 'ci-teacher@example.test' FROM ids;

DO $$
DECLARE
  v ids%ROWTYPE;
  v_res jsonb;
  v_person uuid;
  v_col own_columns%ROWTYPE;
  v_n int;
BEGIN
  SELECT * INTO v FROM ids;
  PERFORM pg_temp.act_as(v.lens_admin);

  -- 1. A new client keeps the sheet's own columns under the sheet's names.
  v_res := import_clients('own.csv', NULL, '{}', jsonb_build_array(jsonb_build_object(
    'name', 'Own Columns Client', 'email', 'own-columns@example.test',
    'own', jsonb_build_array(
      jsonb_build_object('label', 'Shoe size', 'value', '38'),
      jsonb_build_object('label', 'Allergies', 'value', 'Nuts'),
      jsonb_build_object('label', 'Empty one', 'value', '  ')
    ))));
  IF (v_res->>'own_values')::int <> 2 OR (v_res->>'own_different')::int <> 0 THEN
    RAISE EXCEPTION 'FAIL own values kept: %', v_res;
  END IF;
  SELECT id INTO v_person FROM people WHERE email = 'own-columns@example.test';
  SELECT count(*) INTO v_n FROM own_columns WHERE tenant_id = v.lens;
  IF v_n <> 2 THEN
    RAISE EXCEPTION 'FAIL expected 2 columns (an empty value makes none), got %', v_n;
  END IF;
  RAISE NOTICE 'ok  own columns are kept under the sheet''s names; an empty value makes no column';

  -- 2. A private-sounding column starts private; others don't.
  SELECT * INTO v_col FROM own_columns WHERE tenant_id = v.lens AND name = 'Allergies';
  IF NOT v_col.private THEN
    RAISE EXCEPTION 'FAIL Allergies should start private';
  END IF;
  SELECT * INTO v_col FROM own_columns WHERE tenant_id = v.lens AND name = 'Shoe size';
  IF v_col.private OR v_col.teachers_can_see THEN
    RAISE EXCEPTION 'FAIL Shoe size should start admins only, not private';
  END IF;
  IF NOT own_column_looks_private('ת"ז') OR NOT own_column_looks_private('ID') OR own_column_looks_private('Favourite colour') THEN
    RAISE EXCEPTION 'FAIL private-sounding names';
  END IF;
  RAISE NOTICE 'ok  private-sounding columns start private';

  -- 3. A later sheet: the same column by name (case and spaces don't matter), the
  -- same value is fine, a different value waits, and a blank is filled.
  v_res := import_clients('own-again.csv', NULL, '{}', jsonb_build_array(jsonb_build_object(
    'name', 'Own Columns Client', 'email', 'own-columns@example.test',
    'own', jsonb_build_array(
      jsonb_build_object('label', ' shoe  SIZE ', 'value', '39'),
      jsonb_build_object('label', 'Allergies', 'value', 'nuts'),
      jsonb_build_object('label', 'Leotard', 'value', 'M')
    ))));
  IF (v_res->>'own_values')::int <> 1 OR (v_res->>'own_different')::int <> 1 THEN
    RAISE EXCEPTION 'FAIL second sheet: %', v_res;
  END IF;
  IF (SELECT value FROM client_own_values cv JOIN own_columns c ON c.id = cv.column_id
      WHERE cv.person_id = v_person AND c.name = 'Shoe size') <> '38' THEN
    RAISE EXCEPTION 'FAIL a different value must not overwrite';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM client_own_value_differences d JOIN own_columns c ON c.id = d.column_id
                 WHERE d.person_id = v_person AND c.name = 'Shoe size' AND d.value = '39') THEN
    RAISE EXCEPTION 'FAIL the different value should wait on the check list';
  END IF;
  SELECT count(*) INTO v_n FROM own_columns WHERE tenant_id = v.lens;
  IF v_n <> 3 THEN
    RAISE EXCEPTION 'FAIL same-name column made again: % columns', v_n;
  END IF;
  -- The same sheet again adds nothing new.
  v_res := import_clients('own-again.csv', NULL, '{}', jsonb_build_array(jsonb_build_object(
    'name', 'Own Columns Client', 'email', 'own-columns@example.test',
    'own', jsonb_build_array(jsonb_build_object('label', 'Shoe size', 'value', '39')))));
  IF (SELECT count(*) FROM client_own_value_differences WHERE person_id = v_person) <> 1 THEN
    RAISE EXCEPTION 'FAIL the same difference twice';
  END IF;
  RAISE NOTICE 'ok  a later sheet matches by name, fills blanks, and never overwrites';

  -- 4. Join: Leotard into Shoe size (silly but simple). The blank is filled.
  PERFORM own_columns_join(
    (SELECT id FROM own_columns WHERE tenant_id = v.lens AND name = 'Shoe size'),
    (SELECT id FROM own_columns WHERE tenant_id = v.lens AND name = 'Leotard'));
  IF EXISTS (SELECT 1 FROM own_columns WHERE tenant_id = v.lens AND name = 'Leotard') THEN
    RAISE EXCEPTION 'FAIL joined column should go';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM client_own_value_differences d JOIN own_columns c ON c.id = d.column_id
                 WHERE d.person_id = v_person AND c.name = 'Shoe size' AND d.value = 'M') THEN
    RAISE EXCEPTION 'FAIL a joined different value should wait';
  END IF;
  -- Joining a private column into a normal one keeps it private.
  PERFORM own_columns_join(
    (SELECT id FROM own_columns WHERE tenant_id = v.lens AND name = 'Shoe size'),
    (SELECT id FROM own_columns WHERE tenant_id = v.lens AND name = 'Allergies'));
  IF NOT (SELECT private FROM own_columns WHERE tenant_id = v.lens AND name = 'Shoe size') THEN
    RAISE EXCEPTION 'FAIL private should win when joining';
  END IF;
  RAISE NOTICE 'ok  joining fills blanks, keeps differences waiting, and private wins';

  -- 5. Another studio can't put values on this studio's client.
  BEGIN
    INSERT INTO client_own_values (person_id, column_id, tenant_id, value)
    SELECT v_person, c.id, v.other_studio, 'x' FROM own_columns c WHERE c.tenant_id = v.lens LIMIT 1;
    RAISE EXCEPTION 'FAIL cross-studio value';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM LIKE 'FAIL%' THEN RAISE; END IF;
  END;
  RAISE NOTICE 'ok  a value belongs to the client''s own studio';
END;
$$;

-- 6. Who can see them: the admin yes, a teacher only when allowed and not
-- private, a client never, another studio never.
INSERT INTO own_columns (tenant_id, name, teachers_can_see)
SELECT lens, 'Leotard size', true FROM ids;
INSERT INTO client_own_values (person_id, column_id, tenant_id, value)
SELECT p.id, c.id, i.lens, 'S'
FROM ids i JOIN people p ON p.email = 'own-columns@example.test'
JOIN own_columns c ON c.tenant_id = i.lens AND c.name = 'Leotard size';

DO $$ BEGIN PERFORM pg_temp.act_as((SELECT teacher FROM ids)); END $$;
SET ROLE authenticated;
DO $$
BEGIN
  IF (SELECT count(*) FROM own_columns) <> 1 OR (SELECT count(*) FROM client_own_values) <> 1 THEN
    RAISE EXCEPTION 'FAIL teacher sees % columns, % values', (SELECT count(*) FROM own_columns), (SELECT count(*) FROM client_own_values);
  END IF;
  IF (SELECT count(*) FROM client_own_value_differences) <> 0 THEN
    RAISE EXCEPTION 'FAIL teacher sees the check list';
  END IF;
  RAISE NOTICE 'ok  a teacher sees only columns the studio allows';
END $$;
RESET ROLE;

DO $$ BEGIN PERFORM pg_temp.act_as((SELECT parent FROM ids)); END $$;
SET ROLE authenticated;
DO $$
BEGIN
  IF (SELECT count(*) FROM own_columns) + (SELECT count(*) FROM client_own_values) <> 0 THEN
    RAISE EXCEPTION 'FAIL a client sees own columns';
  END IF;
  RAISE NOTICE 'ok  clients never see own columns';
END $$;
RESET ROLE;

DO $$ BEGIN PERFORM pg_temp.act_as((SELECT other_admin FROM ids)); END $$;
SET ROLE authenticated;
DO $$
BEGIN
  IF (SELECT count(*) FROM own_columns) + (SELECT count(*) FROM client_own_values) <> 0 THEN
    RAISE EXCEPTION 'FAIL another studio sees own columns';
  END IF;
  RAISE NOTICE 'ok  another studio never sees them';
END $$;
RESET ROLE;

DO $$ BEGIN PERFORM pg_temp.act_as((SELECT lens_admin FROM ids)); END $$;
SET ROLE authenticated;
DO $$
BEGIN
  IF (SELECT count(*) FROM own_columns) <> 2 THEN
    RAISE EXCEPTION 'FAIL admin sees % columns', (SELECT count(*) FROM own_columns);
  END IF;
  RAISE NOTICE 'ok  the admin sees them all';
END $$;
RESET ROLE;
