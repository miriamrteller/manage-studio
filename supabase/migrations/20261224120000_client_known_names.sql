-- A client's other names, from the studio's own sheet (owner, 24 Dec 2026).
--
-- A client sheet row that matched an existing client by email or phone, but gave a fuller
-- name ("Sam Marlow" for the saved "Marlow"), tells us that name is the same person. It is kept
-- as a known name: never shown as the client's name, which doesn't change. Old income whose
-- payer has exactly that full name then links automatically, unless two clients share it
-- (the clash rule in link_imported_income already leaves those for the studio).

CREATE TABLE client_known_names (
  person_id  UUID        NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  tenant_id  UUID        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name_key   TEXT        NOT NULL CHECK (char_length(name_key) BETWEEN 1 AND 200),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (person_id, name_key)
);
CREATE INDEX idx_client_known_names_tenant_key ON client_known_names(tenant_id, name_key);

COMMENT ON TABLE client_known_names IS
  'Other names a client is known by, from the studio''s own sheet (row matched by email or phone). Used only to link old income; never displayed as the client''s name.';

ALTER TABLE client_known_names ENABLE ROW LEVEL SECURITY;
CREATE POLICY client_known_names_super_admin ON client_known_names
  FOR ALL USING (is_super_admin());
CREATE POLICY client_known_names_admin_select ON client_known_names
  FOR SELECT USING (
    tenant_id = get_my_tenant_id()
    AND EXISTS (SELECT 1 FROM user_profiles WHERE id = (SELECT auth.uid()) AND 'tenant_admin' = ANY(role))
  );
GRANT SELECT ON public.client_known_names TO authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.client_known_names FROM authenticated;
REVOKE ALL ON public.client_known_names FROM anon;

CREATE OR REPLACE FUNCTION public.link_imported_income(p_tenant_id UUID)
RETURNS INT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_count INT := 0;
BEGIN
  IF p_tenant_id IS NULL OR NOT EXISTS (
    SELECT 1 FROM imported_income x
    WHERE x.tenant_id = p_tenant_id AND x.person_id IS NULL AND NOT x.person_set_by_studio
  ) THEN
    RETURN 0;
  END IF;

  WITH r AS (
    SELECT x.id,
           NULLIF(lower(trim(coalesce(x.payer_email, ''))), '') AS email,
           imported_income_name_key(x.payer_name) AS payer,
           imported_income_name_key(x.job_name) AS job
    FROM imported_income x
    WHERE x.tenant_id = p_tenant_id AND x.person_id IS NULL AND NOT x.person_set_by_studio
  ), rk AS (
    SELECT r.*, imported_income_last_word(r.payer) AS payer_last, split_part(r.job, ' ', 1) AS job_first
    FROM r
  ), c AS (
    SELECT p.id,
           NULLIF(lower(trim(coalesce(p.email, ''))), '') AS email,
           imported_income_name_key(p.name) AS name_key
    FROM people p
    WHERE p.tenant_id = p_tenant_id AND p.status = 'active'
  ), ck AS (
    SELECT c.*, split_part(c.name_key, ' ', 1) AS first_word, imported_income_last_word(c.name_key) AS last_word
    FROM c
    WHERE c.name_key <> '' OR c.email IS NOT NULL
  ), cand AS (
    SELECT rk.id AS row_id, ck.id AS person_id, 1 AS step
    FROM rk JOIN ck ON rk.email IS NOT NULL AND ck.email = rk.email
    UNION ALL
    SELECT rk.id, ck.id, 2 FROM rk JOIN ck ON rk.payer <> '' AND ck.name_key = rk.payer
    UNION ALL
    -- A fuller name the studio's own sheet gave for this client (same email or phone).
    SELECT rk.id, kn.person_id, 2
    FROM rk
    JOIN client_known_names kn ON kn.tenant_id = p_tenant_id AND kn.name_key = rk.payer
    JOIN people p ON p.id = kn.person_id AND p.status = 'active'
    WHERE rk.payer <> ''
    UNION ALL
    SELECT rk.id, ck.id, 3 FROM rk JOIN ck ON rk.job <> '' AND ck.name_key = rk.job
    UNION ALL
    SELECT rk.id, ck.id, 4 FROM rk JOIN ck ON
      (char_length(rk.payer_last) > 2 AND rk.payer_last IN (ck.first_word, ck.last_word))
      OR (char_length(rk.job_first) > 2 AND rk.job_first IN (ck.first_word, ck.last_word))
  ), sure AS (
    -- Email and full name together must point at exactly one client.
    SELECT row_id, (array_agg(DISTINCT person_id))[1] AS person_id
    FROM cand
    WHERE step IN (1, 2)
    GROUP BY row_id
    HAVING count(DISTINCT person_id) = 1
  ), clash AS (
    SELECT row_id FROM cand WHERE step IN (1, 2) GROUP BY row_id HAVING count(DISTINCT person_id) > 1
  ), per_step AS (
    SELECT row_id, step, (array_agg(DISTINCT person_id))[1] AS person_id, count(DISTINCT person_id) AS n
    FROM cand
    WHERE step IN (3, 4)
    GROUP BY row_id, step
  ), maybe AS (
    SELECT DISTINCT ON (row_id) row_id, person_id
    FROM per_step
    WHERE n = 1
    ORDER BY row_id, step
  ), linked AS (
    UPDATE imported_income x
    SET person_id = sure.person_id, suggested_person_id = NULL
    FROM sure
    WHERE x.id = sure.row_id AND x.person_id IS NULL AND NOT x.person_set_by_studio
    RETURNING x.id
  )
  -- Every other unlinked row: its one likely client, or none (a clash, or two could fit).
  UPDATE imported_income x
  SET suggested_person_id = s2.person_id
  FROM (
    SELECT r.id, CASE WHEN c.row_id IS NULL THEN m.person_id END AS person_id
    FROM r
    LEFT JOIN maybe m ON m.row_id = r.id
    LEFT JOIN clash c ON c.row_id = r.id
    WHERE NOT EXISTS (SELECT 1 FROM sure WHERE sure.row_id = r.id)
  ) s2
  WHERE x.id = s2.id AND x.suggested_person_id IS DISTINCT FROM s2.person_id;

  SELECT count(*) INTO v_count FROM imported_income x
  WHERE x.tenant_id = p_tenant_id AND x.person_id IS NOT NULL AND NOT x.person_set_by_studio;
  RETURN v_count;
END;
$$;
REVOKE ALL ON FUNCTION public.link_imported_income(UUID) FROM PUBLIC, anon, authenticated;

-- The import screen sends, after an import, each sheet name that matched an existing client by
-- email or phone. Only names that differ from the client's own are kept. Then old income links.
CREATE OR REPLACE FUNCTION public.remember_client_names(p_names JSONB)
RETURNS INT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tenant_id UUID;
  v_count     INT := 0;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM user_profiles
    WHERE id = auth.uid() AND ('tenant_admin' = ANY(role) OR 'super_admin' = ANY(role))
  ) THEN
    RAISE EXCEPTION 'Forbidden';
  END IF;
  v_tenant_id := get_my_tenant_id();
  IF v_tenant_id IS NULL THEN
    RAISE EXCEPTION 'Tenant not found';
  END IF;
  IF p_names IS NULL OR jsonb_typeof(p_names) <> 'array' THEN
    RETURN 0;
  END IF;

  INSERT INTO client_known_names (person_id, tenant_id, name_key)
  SELECT DISTINCT p.id, v_tenant_id, left(imported_income_name_key(e->>'name'), 200)
  FROM jsonb_array_elements(p_names) e
  JOIN people p ON p.id = NULLIF(e->>'person_id', '')::uuid AND p.tenant_id = v_tenant_id
  WHERE imported_income_name_key(e->>'name') <> ''
    AND imported_income_name_key(e->>'name') <> imported_income_name_key(p.name)
  ON CONFLICT DO NOTHING;
  GET DIAGNOSTICS v_count = ROW_COUNT;

  IF v_count > 0 THEN
    PERFORM link_imported_income(v_tenant_id);
  END IF;
  RETURN v_count;
END;
$$;
REVOKE ALL ON FUNCTION public.remember_client_names(JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.remember_client_names(JSONB) TO authenticated;
