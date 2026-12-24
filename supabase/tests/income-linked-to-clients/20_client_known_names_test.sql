-- Follow-up (24 Dec 2026): a client sheet row matched by email to "Marlow" but named
-- "Sam Marlow" keeps that fuller name as a known name, so old income from "Sam Marlow" links.
-- The client's own name never changes; two clients known by one name link nothing.
CREATE TEMP TABLE kn AS SELECT
  gen_random_uuid() AS studio, gen_random_uuid() AS other_studio, gen_random_uuid() AS admin,
  gen_random_uuid() AS marlow, gen_random_uuid() AS ron_a, gen_random_uuid() AS ron_b,
  gen_random_uuid() AS other_client;
GRANT SELECT ON kn TO authenticated;

INSERT INTO tenants (id, name, subdomain, contact_email)
SELECT studio, 'Known names studio', 'kn-' || substr(md5(random()::text), 1, 8), 'kn@example.test' FROM kn
UNION ALL
SELECT other_studio, 'Other', 'kn-o-' || substr(md5(random()::text), 1, 8), 'kno@example.test' FROM kn;
INSERT INTO auth.users (id, email) SELECT admin, 'kn-admin@example.test' FROM kn;
INSERT INTO user_profiles (id, tenant_id, role, email)
SELECT admin, studio, ARRAY['tenant_admin'], 'kn-admin@example.test' FROM kn
ON CONFLICT (id) DO UPDATE SET tenant_id = EXCLUDED.tenant_id, role = EXCLUDED.role, email = EXCLUDED.email;

INSERT INTO people (id, tenant_id, name, email)
SELECT marlow, studio, 'Marlow', 'kn-k@example.test' FROM kn
UNION ALL SELECT ron_a, studio, 'Ron', 'kn-ra@example.test' FROM kn
UNION ALL SELECT ron_b, studio, 'R. Thornby', 'kn-rb@example.test' FROM kn
UNION ALL SELECT other_client, other_studio, 'Elsewhere', NULL FROM kn;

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
  v kn%ROWTYPE;
  v_kept int;
BEGIN
  SELECT * INTO v FROM kn;
  PERFORM pg_temp.act_as(v.admin);

  PERFORM import_finance_rows('kn.xlsx', 'Entries', 'kn1', '{}', jsonb_build_array(
    jsonb_build_object('kind', 'income', 'date', '2025-03-04', 'amount_minor', 1000, 'name', 'Sam Marlow', 'fingerprint', 'kn_eli'),
    jsonb_build_object('kind', 'income', 'date', '2025-03-04', 'amount_minor', 1000, 'name', 'Ron Thornby', 'fingerprint', 'kn_ron')
  ));
  IF pg_temp.client_of('kn_eli') IS NOT NULL THEN RAISE EXCEPTION 'FAIL linked before the name was known'; END IF;

  -- 1. The fuller name is kept; the client's own name and another studio's client are not.
  v_kept := remember_client_names(jsonb_build_array(
    jsonb_build_object('person_id', v.marlow, 'name', 'Sam  MARLOW'),
    jsonb_build_object('person_id', v.marlow, 'name', 'Marlow'),
    jsonb_build_object('person_id', v.other_client, 'name', 'Sam Marlow')
  ));
  IF v_kept <> 1 THEN RAISE EXCEPTION 'FAIL kept % names, expected 1', v_kept; END IF;
  IF (SELECT name FROM people WHERE id = v.marlow) <> 'Marlow' THEN RAISE EXCEPTION 'FAIL client name changed'; END IF;

  -- 2. Old income with exactly that full name now links, and the suggestion is cleared.
  IF pg_temp.client_of('kn_eli') IS DISTINCT FROM v.marlow THEN RAISE EXCEPTION 'FAIL known name did not link'; END IF;
  IF pg_temp.suggested_for('kn_eli') IS NOT NULL THEN RAISE EXCEPTION 'FAIL suggestion left on a linked row'; END IF;

  -- 3. Two clients known by the same name: a clash, nothing links.
  PERFORM remember_client_names(jsonb_build_array(
    jsonb_build_object('person_id', v.ron_a, 'name', 'Ron Thornby'),
    jsonb_build_object('person_id', v.ron_b, 'name', 'Ron Thornby')
  ));
  IF pg_temp.client_of('kn_ron') IS NOT NULL THEN RAISE EXCEPTION 'FAIL linked when two clients share a known name'; END IF;

  -- 4. Remembering again adds nothing; a bad payload is ignored, not an error.
  IF remember_client_names(jsonb_build_array(jsonb_build_object('person_id', v.marlow, 'name', 'Sam Marlow'))) <> 0 THEN
    RAISE EXCEPTION 'FAIL same name kept twice';
  END IF;
  IF remember_client_names('{}'::jsonb) <> 0 THEN RAISE EXCEPTION 'FAIL object payload'; END IF;

  RAISE NOTICE 'client known names: all checks passed';
END;
$$;

-- 5. Studios read their own known names only; nobody writes the table directly.
SET ROLE authenticated;
DO $$
BEGIN
  IF (SELECT count(*) FROM client_known_names) <> 3 THEN RAISE EXCEPTION 'FAIL admin sees % known names', (SELECT count(*) FROM client_known_names); END IF;
  BEGIN
    INSERT INTO client_known_names (person_id, tenant_id, name_key) SELECT ron_a, studio, 'x' FROM kn;
    RAISE EXCEPTION 'FAIL direct insert allowed';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END;
$$;
RESET ROLE;
