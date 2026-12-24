-- Old income linked to clients (owner, 24 Dec 2026).
--
-- Income rows imported from a studio's own spreadsheet (imported_income) kept only the
-- payer's name as text, so a client's page never showed what they had paid before, and
-- importing clients afterwards linked nothing. Now each row has person_id:
--
-- * Set automatically only when it is certain (link_imported_income): the same email or the
--   same full name, and both point at one client (owner, 24 Dec 2026: "we need to be super
--   careful about financial data"). A receipt goes to the linked client's email, so a guess
--   must never be a link.
-- * Anything less certain is only a suggestion (suggested_person_id): a client named like the
--   job, or the only client whose name starts or ends with the payer's surname. The studio
--   confirms it with one tap. A suggestion is never used for an email or a receipt.
-- * Runs after every income import (rows inserted) and whenever clients are added or their
--   name, email or status change (so a client import links the history straight away).
-- * The studio can change it in Finance > Import (set_imported_income_client). A row the
--   studio set is never changed automatically again (person_set_by_studio).
--
-- No amounts move: this income is already counted in Finance. Rows that became a payment
-- (payment_id) are linked too; that payment's own client is untouched.

ALTER TABLE imported_income
  ADD COLUMN person_id UUID REFERENCES people(id) ON DELETE SET NULL,
  ADD COLUMN person_set_by_studio BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN suggested_person_id UUID REFERENCES people(id) ON DELETE SET NULL;

CREATE INDEX idx_imported_income_person ON imported_income(person_id) WHERE person_id IS NOT NULL;

COMMENT ON COLUMN imported_income.person_id IS
  'The client this income came from: set automatically only on the same email or full name with no clash (link_imported_income), or by the studio.';
COMMENT ON COLUMN imported_income.suggested_person_id IS
  'A likely client (same surname or named like the job) for the studio to confirm. Never used for an email or a receipt.';
COMMENT ON COLUMN imported_income.person_set_by_studio IS
  'True once the studio chose the client (or chose none) in Finance > Import: never changed automatically again.';

-- The name key: the same as the import screen's normalise() (lower case, bidi marks and
-- punctuation out, one space between words).
CREATE OR REPLACE FUNCTION public.imported_income_name_key(p_value TEXT)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  SELECT btrim(regexp_replace(regexp_replace(
    lower(regexp_replace(coalesce(p_value, ''), '[\u200e\u200f\u202a-\u202e]', '', 'g')),
    '[^[:alnum:]"''/[:space:]]+', ' ', 'g'), '[[:space:]]+', ' ', 'g'));
$$;

CREATE OR REPLACE FUNCTION public.imported_income_last_word(p_key TEXT)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  SELECT CASE WHEN coalesce(p_key, '') = '' THEN '' ELSE (regexp_split_to_array(p_key, ' '))[array_length(regexp_split_to_array(p_key, ' '), 1)] END;
$$;

-- Links the studio's unlinked rows where it is certain, and suggests where it is likely.
-- Returns how many rows are linked automatically.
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

-- After an income import: link the new rows.
CREATE OR REPLACE FUNCTION public.imported_income_link_new_rows()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tenant UUID;
BEGIN
  FOR v_tenant IN SELECT DISTINCT n.tenant_id FROM new_rows n LOOP
    PERFORM link_imported_income(v_tenant);
  END LOOP;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.imported_income_link_new_rows() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER imported_income_link_after_insert
  AFTER INSERT ON imported_income
  REFERENCING NEW TABLE AS new_rows
  FOR EACH STATEMENT EXECUTE FUNCTION public.imported_income_link_new_rows();

-- Clients added: link the studio's unlinked rows (a client import links them at once).
CREATE OR REPLACE FUNCTION public.imported_income_link_new_people()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tenant UUID;
BEGIN
  FOR v_tenant IN SELECT DISTINCT n.tenant_id FROM new_people n WHERE n.tenant_id IS NOT NULL LOOP
    PERFORM link_imported_income(v_tenant);
  END LOOP;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.imported_income_link_new_people() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER people_link_imported_income_after_insert
  AFTER INSERT ON people
  REFERENCING NEW TABLE AS new_people
  FOR EACH STATEMENT EXECUTE FUNCTION public.imported_income_link_new_people();

-- A client's name, email or status changed: link again (only rows still unlinked).
CREATE OR REPLACE FUNCTION public.imported_income_link_changed_people()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tenant UUID;
BEGIN
  FOR v_tenant IN
    SELECT DISTINCT n.tenant_id
    FROM new_people n JOIN old_people o ON o.id = n.id
    WHERE n.tenant_id IS NOT NULL
      AND (n.name IS DISTINCT FROM o.name OR n.email IS DISTINCT FROM o.email OR n.status IS DISTINCT FROM o.status)
  LOOP
    PERFORM link_imported_income(v_tenant);
  END LOOP;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.imported_income_link_changed_people() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER people_link_imported_income_after_update
  AFTER UPDATE ON people
  REFERENCING OLD TABLE AS old_people NEW TABLE AS new_people
  FOR EACH STATEMENT EXECUTE FUNCTION public.imported_income_link_changed_people();

-- The studio chooses the client for a row (or none: p_person_id NULL).
CREATE OR REPLACE FUNCTION public.set_imported_income_client(p_income_id UUID, p_person_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tenant_id UUID;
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
  IF p_person_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM people p WHERE p.id = p_person_id AND p.tenant_id = v_tenant_id
  ) THEN
    RAISE EXCEPTION 'Client not found';
  END IF;

  UPDATE imported_income
  SET person_id = p_person_id, person_set_by_studio = true, suggested_person_id = NULL
  WHERE id = p_income_id AND tenant_id = v_tenant_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Income row not found';
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.set_imported_income_client(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_imported_income_client(UUID, UUID) TO authenticated;

-- Link the income every studio already imported.
SELECT public.link_imported_income(s.tenant_id)
FROM (SELECT DISTINCT tenant_id FROM imported_income) s;
