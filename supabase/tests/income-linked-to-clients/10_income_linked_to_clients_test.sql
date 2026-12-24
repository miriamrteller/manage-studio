-- Bug (24 Dec 2026): income imported from a studio's spreadsheet kept only the payer's name,
-- so it never reached the client, and importing clients later linked nothing.
-- link_imported_income + its triggers + set_imported_income_client.
CREATE TEMP TABLE ids AS SELECT
  gen_random_uuid() AS studio, gen_random_uuid() AS other_studio,
  gen_random_uuid() AS admin, gen_random_uuid() AS parent,
  gen_random_uuid() AS marlow, gen_random_uuid() AS thornby_a, gen_random_uuid() AS thornby_b,
  gen_random_uuid() AS other_client;
GRANT SELECT ON ids TO authenticated;

INSERT INTO tenants (id, name, subdomain, contact_email)
SELECT studio, 'Lens studio', 'il-' || substr(md5(random()::text), 1, 8), 'l@example.test' FROM ids
UNION ALL
SELECT other_studio, 'Other studio', 'il-o-' || substr(md5(random()::text), 1, 8), 'o@example.test' FROM ids;

INSERT INTO auth.users (id, email)
SELECT admin, 'il-admin@example.test' FROM ids
UNION ALL SELECT parent, 'il-parent@example.test' FROM ids;

INSERT INTO user_profiles (id, tenant_id, role, email)
SELECT admin, studio, ARRAY['tenant_admin'], 'il-admin@example.test' FROM ids
UNION ALL SELECT parent, studio, ARRAY['parent'], 'il-parent@example.test' FROM ids
ON CONFLICT (id) DO UPDATE SET tenant_id = EXCLUDED.tenant_id, role = EXCLUDED.role, email = EXCLUDED.email;

-- Clients already there: one saved by surname only, two with the same surname, one elsewhere.
INSERT INTO people (id, tenant_id, name, email)
SELECT marlow, studio, 'Marlow', 'k@example.test' FROM ids
UNION ALL SELECT thornby_a, studio, 'Thornby A', NULL FROM ids
UNION ALL SELECT thornby_b, studio, 'Thornby B', NULL FROM ids
UNION ALL SELECT other_client, other_studio, 'Dana Pemberly', 'dana@example.test' FROM ids;

CREATE FUNCTION pg_temp.act_as(p_user uuid) RETURNS void LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, false);
  SELECT set_config('request.jwt.claim.sub', p_user::text, false);
$$;

CREATE FUNCTION pg_temp.error_of(p_sql text) RETURNS text LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE p_sql;
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  RETURN SQLERRM;
END;
$$;

CREATE FUNCTION pg_temp.client_of(p_fp text) RETURNS uuid LANGUAGE sql AS $$
  SELECT person_id FROM imported_income WHERE fingerprint = p_fp;
$$;

CREATE FUNCTION pg_temp.suggested_for(p_fp text) RETURNS uuid LANGUAGE sql AS $$
  SELECT suggested_person_id FROM imported_income WHERE fingerprint = p_fp;
$$;

DO $$
DECLARE
  v ids%ROWTYPE;
  v_new uuid;
  v_err text;
BEGIN
  SELECT * INTO v FROM ids;
  PERFORM pg_temp.act_as(v.admin);

  PERFORM import_finance_rows('book.xlsx', 'Entries', 'fp1', '{}', jsonb_build_array(
    jsonb_build_object('kind', 'income', 'date', '2025-03-04', 'amount_minor', 1000, 'name', 'Sam Marlow', 'fingerprint', 'surname'),
    jsonb_build_object('kind', 'income', 'date', '2025-03-04', 'amount_minor', 1000, 'name', 'Ron Thornby', 'fingerprint', 'two_fit'),
    jsonb_build_object('kind', 'income', 'date', '2025-04-04', 'amount_minor', 2000, 'name', 'ron thornby', 'fingerprint', 'two_fit_again'),
    jsonb_build_object('kind', 'income', 'date', '2025-03-04', 'amount_minor', 1000, 'name', 'Dana  PEMBERLY', 'fingerprint', 'later'),
    jsonb_build_object('kind', 'income', 'date', '2025-03-04', 'amount_minor', 1000, 'name', 'Someone', 'job_name', 'Marlow wedding', 'fingerprint', 'job')
  ));

  -- 1. A surname or job match is only a suggestion: never a link, so no receipt goes to a guess
  --    (owner, 24 Dec 2026: be super careful with financial data). Never another studio's client.
  IF pg_temp.client_of('surname') IS NOT NULL THEN RAISE EXCEPTION 'FAIL linked on surname alone'; END IF;
  IF pg_temp.suggested_for('surname') IS DISTINCT FROM v.marlow THEN RAISE EXCEPTION 'FAIL surname suggestion'; END IF;
  IF pg_temp.client_of('job') IS NOT NULL THEN RAISE EXCEPTION 'FAIL linked on job alone'; END IF;
  IF pg_temp.suggested_for('job') IS DISTINCT FROM v.marlow THEN RAISE EXCEPTION 'FAIL job suggestion'; END IF;
  IF pg_temp.client_of('two_fit') IS NOT NULL OR pg_temp.suggested_for('two_fit') IS NOT NULL THEN
    RAISE EXCEPTION 'FAIL linked or suggested when two clients fit';
  END IF;
  IF pg_temp.client_of('later') IS NOT NULL THEN RAISE EXCEPTION 'FAIL linked to another studio''s client'; END IF;
  RAISE NOTICE 'ok  only a sure match links; a likely one is a suggestion';

  -- 2. Importing clients afterwards links their old income straight away (same name).
  PERFORM import_clients('clients.xlsx', NULL, '{}', jsonb_build_array(
    jsonb_build_object('name', 'Dana Pemberly', 'email', 'dana.c@example.test')));
  SELECT id INTO v_new FROM people WHERE tenant_id = v.studio AND name = 'Dana Pemberly';
  IF pg_temp.client_of('later') IS DISTINCT FROM v_new THEN RAISE EXCEPTION 'FAIL client import did not link'; END IF;
  RAISE NOTICE 'ok  a client import links the old income';

  -- 2b. The same email links; an email and a name that point at two clients is a clash: no link.
  PERFORM import_finance_rows('book.xlsx', 'More', 'fp2', '{}', jsonb_build_array(
    jsonb_build_object('kind', 'income', 'date', '2025-05-04', 'amount_minor', 1000, 'name', 'K. Family', 'email', 'K@example.test', 'fingerprint', 'by_email'),
    jsonb_build_object('kind', 'income', 'date', '2025-05-04', 'amount_minor', 1000, 'name', 'Dana Pemberly', 'email', 'k@example.test', 'fingerprint', 'clash')
  ));
  IF pg_temp.client_of('by_email') IS DISTINCT FROM v.marlow THEN RAISE EXCEPTION 'FAIL email link'; END IF;
  IF pg_temp.client_of('clash') IS NOT NULL OR pg_temp.suggested_for('clash') IS NOT NULL THEN
    RAISE EXCEPTION 'FAIL linked or suggested on a clash';
  END IF;
  RAISE NOTICE 'ok  same email links; a clash links nothing';

  -- 3. The studio chooses (or clears) the client; that choice is never changed automatically.
  IF set_imported_income_client((SELECT id FROM imported_income WHERE fingerprint = 'two_fit'), v.thornby_b) <> 2 THEN
    RAISE EXCEPTION 'FAIL count of rows set';
  END IF;
  IF pg_temp.client_of('two_fit') IS DISTINCT FROM v.thornby_b THEN RAISE EXCEPTION 'FAIL studio choice'; END IF;
  -- One choice covers every row from the same payer (bug: each payment had to be picked).
  IF pg_temp.client_of('two_fit_again') IS DISTINCT FROM v.thornby_b THEN RAISE EXCEPTION 'FAIL same payer not covered'; END IF;
  PERFORM set_imported_income_client((SELECT id FROM imported_income WHERE fingerprint = 'surname'), NULL);
  UPDATE people SET name = 'Marlow E' WHERE id = v.marlow;
  IF pg_temp.client_of('surname') IS NOT NULL THEN RAISE EXCEPTION 'FAIL studio''s "none" was overwritten'; END IF;
  RAISE NOTICE 'ok  the studio''s choice stays';

  -- 4. Only the studio's own admin, only its own clients.
  v_err := pg_temp.error_of(format('SELECT set_imported_income_client(%L, %L)',
    (SELECT id FROM imported_income WHERE fingerprint = 'job'), v.other_client));
  IF v_err IS DISTINCT FROM 'Client not found' THEN RAISE EXCEPTION 'FAIL other studio client: %', v_err; END IF;
  PERFORM pg_temp.act_as(v.parent);
  v_err := pg_temp.error_of(format('SELECT set_imported_income_client(%L, NULL)',
    (SELECT id FROM imported_income WHERE fingerprint = 'job')));
  IF v_err IS DISTINCT FROM 'Forbidden' THEN RAISE EXCEPTION 'FAIL parent can set: %', v_err; END IF;
  RAISE NOTICE 'ok  only the studio admin chooses, from its own clients';

  -- 5. Deleting a client keeps the income, unlinked.
  PERFORM pg_temp.act_as(v.admin);
  DELETE FROM people WHERE id = v.thornby_b;
  IF NOT EXISTS (SELECT 1 FROM imported_income WHERE fingerprint = 'two_fit' AND person_id IS NULL) THEN
    RAISE EXCEPTION 'FAIL income lost with the client';
  END IF;
  RAISE NOTICE 'ok  deleting a client keeps the income';
END;
$$;
