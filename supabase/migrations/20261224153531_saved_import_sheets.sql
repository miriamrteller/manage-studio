-- =============================================================================
-- Saved sheets (owner, 24 Dec 2026): every spreadsheet a studio uploads to an import is kept,
-- privately, so it can be imported again after a fix or once new columns are supported,
-- without anyone hunting for the file. A sheet is saved the moment it is chosen, before
-- anything is imported, so a sheet whose import stops is kept too.
--
--   * Private bucket import-sheets, one folder per studio: <tenant>/<sheet>/<file>.
--     Only the studio's admins can read, add or delete files in their own folder.
--   * Kept 30 days after it was last used (owner, 24 Dec 2026), then deleted by
--     expire-scheduling-holds (no new Edge Function). The number lives in
--     packages/shared/src/savedSheets.ts.
--   * One sheet can hold several tabs: tab_mappings keeps, per tab, what it held and how its
--     columns were matched, so Import again comes back matched like last time.
--   * Deleting a client deletes the saved sheets they were imported from, so their details
--     aren't kept anywhere (trigger on people).
--
-- ADDITIVE: new tables, bucket, policies and functions only.
-- =============================================================================

CREATE TABLE IF NOT EXISTS import_sheets (
  id             UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      UUID        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  -- What the sheet holds, as the import guessed it: clients, money, mixed, ... (free text).
  kind           TEXT        NOT NULL CHECK (kind ~ '^[a-z_]{1,40}$'),
  file_name      TEXT        NOT NULL CHECK (char_length(file_name) BETWEEN 1 AND 255),
  -- <tenant>/<sheet id>/<random>.<ext>: never the file's own name (it may hold a person's name).
  file_path      TEXT        NOT NULL UNIQUE CHECK (char_length(file_path) <= 300),
  size_bytes     BIGINT      NOT NULL CHECK (size_bytes >= 0),
  content_type   TEXT        CHECK (content_type IS NULL OR char_length(content_type) <= 200),
  -- SHA-256 of the file (hex), so uploading the same file again finds the saved one.
  fingerprint    TEXT        NOT NULL CHECK (fingerprint ~ '^[0-9a-f]{64}$'),
  -- { "<tab name>": { "kind": "clients", "columns": { ... } }, ... }
  tab_mappings   JSONB       NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(tab_mappings) = 'object'),
  -- What happened the last time it was imported: { "ok": bool, "added": n, "skipped": n, ... }
  last_result    JSONB       CHECK (last_result IS NULL OR jsonb_typeof(last_result) = 'object'),
  uploaded_by    UUID        REFERENCES user_profiles(id) ON DELETE SET NULL,
  uploaded_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  replaced_at    TIMESTAMPTZ,
  last_import_at TIMESTAMPTZ,
  -- The 30 days count from here: upload, Replace and Import again all move it.
  last_used_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT import_sheets_fingerprint UNIQUE (tenant_id, fingerprint)
);

CREATE INDEX IF NOT EXISTS idx_import_sheets_tenant ON import_sheets (tenant_id, last_used_at DESC);
CREATE INDEX IF NOT EXISTS idx_import_sheets_last_used ON import_sheets (last_used_at);
CREATE INDEX IF NOT EXISTS idx_import_sheets_uploaded_by ON import_sheets (uploaded_by);

COMMENT ON TABLE import_sheets IS
  'Spreadsheets a studio uploaded to an import, kept privately for re-use (30 days after last use). Files in the private bucket import-sheets.';

-- Every import made from a sheet, whatever kind of batch it made. batch_kind names the table:
-- clients = client_import_batches, money = finance_import_batches (more can follow).
CREATE TABLE IF NOT EXISTS import_sheet_batches (
  sheet_id   UUID        NOT NULL REFERENCES import_sheets(id) ON DELETE CASCADE,
  tenant_id  UUID        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  batch_kind TEXT        NOT NULL CHECK (batch_kind ~ '^[a-z_]{1,40}$'),
  batch_id   UUID        NOT NULL,
  tab_name   TEXT        CHECK (tab_name IS NULL OR char_length(tab_name) <= 255),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (sheet_id, batch_kind, batch_id)
);

CREATE INDEX IF NOT EXISTS idx_import_sheet_batches_batch ON import_sheet_batches (batch_kind, batch_id);
CREATE INDEX IF NOT EXISTS idx_import_sheet_batches_tenant ON import_sheet_batches (tenant_id);

COMMENT ON TABLE import_sheet_batches IS
  'Which import batches were made from which saved sheet. Written only by record_import_sheet_use.';

ALTER TABLE import_sheets ENABLE ROW LEVEL SECURITY;
ALTER TABLE import_sheet_batches ENABLE ROW LEVEL SECURITY;

-- Studio admins read their own studio's list. Every write goes through the functions below.
DROP POLICY IF EXISTS import_sheets_admin_read ON import_sheets;
CREATE POLICY import_sheets_admin_read ON import_sheets FOR SELECT
  USING (tenant_id = (SELECT get_my_tenant_id()) AND (SELECT is_my_studio_admin()));
DROP POLICY IF EXISTS import_sheet_batches_admin_read ON import_sheet_batches;
CREATE POLICY import_sheet_batches_admin_read ON import_sheet_batches FOR SELECT
  USING (tenant_id = (SELECT get_my_tenant_id()) AND (SELECT is_my_studio_admin()));

GRANT SELECT ON TABLE import_sheets, import_sheet_batches TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE import_sheets, import_sheet_batches TO service_role;

-- ---------------------------------------------------------------------------------------------
-- Private files, one folder per studio. 25 MB per file: anything a studio uploads is kept,
-- even a file the import can't read yet ("never block the upload", owner 24 Dec 2026).
INSERT INTO storage.buckets (id, name, public, file_size_limit)
VALUES ('import-sheets', 'import-sheets', false, 26214400)
ON CONFLICT (id) DO UPDATE SET public = false, file_size_limit = EXCLUDED.file_size_limit;

DROP POLICY IF EXISTS "Studio admins read their saved sheets" ON storage.objects;
CREATE POLICY "Studio admins read their saved sheets"
  ON storage.objects FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'import-sheets'
    AND (storage.foldername(name))[1] = public.get_my_tenant_id()::text
    AND public.is_my_studio_admin()
  );

-- Only into a sheet the studio has already registered (save_import_sheet / replace_import_sheet
-- hand out the path), so no file sits in the bucket without its row.
DROP POLICY IF EXISTS "Studio admins upload their saved sheets" ON storage.objects;
CREATE POLICY "Studio admins upload their saved sheets"
  ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'import-sheets'
    AND (storage.foldername(name))[1] = public.get_my_tenant_id()::text
    AND public.is_my_studio_admin()
    AND EXISTS (SELECT 1 FROM public.import_sheets s
                WHERE s.file_path = storage.objects.name AND s.tenant_id = public.get_my_tenant_id())
  );

DROP POLICY IF EXISTS "Studio admins delete their saved sheets" ON storage.objects;
CREATE POLICY "Studio admins delete their saved sheets"
  ON storage.objects FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'import-sheets'
    AND (storage.foldername(name))[1] = public.get_my_tenant_id()::text
    AND public.is_my_studio_admin()
  );

-- ---------------------------------------------------------------------------------------------
-- Path for a new copy of a sheet: <tenant>/<sheet>/<random>.<ext>.
CREATE OR REPLACE FUNCTION public.import_sheet_path(p_tenant_id UUID, p_sheet_id UUID, p_file_name TEXT)
RETURNS TEXT
LANGUAGE sql
VOLATILE
SET search_path = public
AS $$
  SELECT p_tenant_id::text || '/' || p_sheet_id::text || '/' || gen_random_uuid()::text
    || coalesce('.' || lower(substring(p_file_name FROM '\.([A-Za-z0-9]{1,8})$')), '');
$$;

REVOKE ALL ON FUNCTION public.import_sheet_path(UUID, UUID, TEXT) FROM PUBLIC, anon, authenticated;

-- Save a sheet the studio just chose. Returns { id, path, existing }. When the same file
-- (same fingerprint) is already saved, nothing new is made: its 30 days start again and
-- existing is true. The browser uploads to path either way (a copy already there is left as it
-- is), so a sheet whose first upload broke off gets its file.
CREATE OR REPLACE FUNCTION public.save_import_sheet(
  p_kind         TEXT,
  p_file_name    TEXT,
  p_size_bytes   BIGINT,
  p_fingerprint  TEXT,
  p_content_type TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tenant_id UUID := client_import_admin_tenant();
  v_row       import_sheets%ROWTYPE;
  v_id        UUID := gen_random_uuid();
BEGIN
  SELECT * INTO v_row FROM import_sheets
  WHERE tenant_id = v_tenant_id AND fingerprint = lower(p_fingerprint);
  IF FOUND THEN
    UPDATE import_sheets SET last_used_at = now() WHERE id = v_row.id;
    RETURN jsonb_build_object('id', v_row.id, 'path', v_row.file_path, 'existing', true);
  END IF;

  INSERT INTO import_sheets (id, tenant_id, kind, file_name, file_path, size_bytes, content_type,
                             fingerprint, uploaded_by)
  VALUES (v_id, v_tenant_id, p_kind, left(p_file_name, 255),
          import_sheet_path(v_tenant_id, v_id, p_file_name), p_size_bytes, left(p_content_type, 200),
          lower(p_fingerprint), auth.uid())
  RETURNING * INTO v_row;

  RETURN jsonb_build_object('id', v_row.id, 'path', v_row.file_path, 'existing', false);
END;
$$;

REVOKE ALL ON FUNCTION public.save_import_sheet(TEXT, TEXT, BIGINT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_import_sheet(TEXT, TEXT, BIGINT, TEXT, TEXT) TO authenticated, service_role;

-- Replace a saved sheet with a newer version. Returns { path, old_path }: the browser uploads
-- to path, then deletes old_path. Nothing already imported changes; its 30 days start again.
CREATE OR REPLACE FUNCTION public.replace_import_sheet(
  p_id           UUID,
  p_file_name    TEXT,
  p_size_bytes   BIGINT,
  p_fingerprint  TEXT,
  p_content_type TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tenant_id UUID := client_import_admin_tenant();
  v_old       TEXT;
  v_new       TEXT;
BEGIN
  SELECT file_path INTO v_old FROM import_sheets WHERE id = p_id AND tenant_id = v_tenant_id;
  IF v_old IS NULL THEN
    RAISE EXCEPTION 'Sheet not found';
  END IF;
  -- The newer version is already saved as another sheet: keep one copy only.
  DELETE FROM import_sheets
  WHERE tenant_id = v_tenant_id AND fingerprint = lower(p_fingerprint) AND id <> p_id;

  v_new := import_sheet_path(v_tenant_id, p_id, p_file_name);
  UPDATE import_sheets
  SET file_name = left(p_file_name, 255), file_path = v_new, size_bytes = p_size_bytes,
      content_type = left(p_content_type, 200), fingerprint = lower(p_fingerprint),
      replaced_at = now(), last_used_at = now()
  WHERE id = p_id;
  RETURN jsonb_build_object('path', v_new, 'old_path', v_old);
END;
$$;

REVOKE ALL ON FUNCTION public.replace_import_sheet(UUID, TEXT, BIGINT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.replace_import_sheet(UUID, TEXT, BIGINT, TEXT, TEXT) TO authenticated, service_role;

-- After an import (or a try that stopped): remember how each tab was matched, what happened,
-- and which batches it made. p_batches: [{ "kind": "clients" | "money", "batch_id": uuid,
-- "tab": "Sheet1" }]. Batches must belong to this studio.
CREATE OR REPLACE FUNCTION public.record_import_sheet_use(
  p_id           UUID,
  p_tab_mappings JSONB DEFAULT '{}'::jsonb,
  p_result       JSONB DEFAULT NULL,
  p_batches      JSONB DEFAULT '[]'::jsonb
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tenant_id UUID := client_import_admin_tenant();
  v_b         JSONB;
  v_kind      TEXT;
  v_batch     UUID;
  v_ok        BOOLEAN;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM import_sheets WHERE id = p_id AND tenant_id = v_tenant_id) THEN
    RAISE EXCEPTION 'Sheet not found';
  END IF;

  UPDATE import_sheets
  SET tab_mappings = tab_mappings || CASE WHEN jsonb_typeof(p_tab_mappings) = 'object'
                                          THEN p_tab_mappings ELSE '{}'::jsonb END,
      last_result = CASE WHEN jsonb_typeof(p_result) = 'object' THEN p_result ELSE last_result END,
      last_import_at = CASE WHEN p_result IS NULL THEN last_import_at ELSE now() END,
      last_used_at = now()
  WHERE id = p_id;

  FOR v_b IN SELECT * FROM jsonb_array_elements(CASE WHEN jsonb_typeof(p_batches) = 'array'
                                                     THEN p_batches ELSE '[]'::jsonb END)
  LOOP
    v_kind := v_b->>'kind';
    v_batch := (v_b->>'batch_id')::uuid;
    v_ok := CASE v_kind
      WHEN 'clients' THEN EXISTS (SELECT 1 FROM client_import_batches WHERE id = v_batch AND tenant_id = v_tenant_id)
      WHEN 'money'   THEN EXISTS (SELECT 1 FROM finance_import_batches WHERE id = v_batch AND tenant_id = v_tenant_id)
      ELSE false
    END;
    IF NOT v_ok THEN
      RAISE EXCEPTION 'Import not found';
    END IF;
    INSERT INTO import_sheet_batches (sheet_id, tenant_id, batch_kind, batch_id, tab_name)
    VALUES (p_id, v_tenant_id, v_kind, v_batch, left(v_b->>'tab', 255))
    ON CONFLICT DO NOTHING;
  END LOOP;
END;
$$;

REVOKE ALL ON FUNCTION public.record_import_sheet_use(UUID, JSONB, JSONB, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_import_sheet_use(UUID, JSONB, JSONB, JSONB) TO authenticated, service_role;

-- Delete a saved sheet. Returns its file path, which the browser then removes from the bucket
-- (expire-scheduling-holds removes any file left behind). Clients and money already imported stay.
CREATE OR REPLACE FUNCTION public.delete_import_sheet(p_id UUID)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tenant_id UUID := client_import_admin_tenant();
  v_path      TEXT;
BEGIN
  DELETE FROM import_sheets WHERE id = p_id AND tenant_id = v_tenant_id RETURNING file_path INTO v_path;
  IF v_path IS NULL THEN
    RAISE EXCEPTION 'Sheet not found';
  END IF;
  RETURN v_path;
END;
$$;

REVOKE ALL ON FUNCTION public.delete_import_sheet(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_import_sheet(UUID) TO authenticated, service_role;

-- Files with no saved sheet behind them: the sheet was deleted (by the studio, by the 30 days,
-- with a client, or with the whole studio) or replaced. An hour's grace covers an upload that is
-- still on its way. For expire-scheduling-holds only.
CREATE OR REPLACE FUNCTION public.import_sheet_orphan_paths(p_limit INT DEFAULT 100)
RETURNS SETOF TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, storage
AS $$
  SELECT o.name
  FROM storage.objects o
  WHERE o.bucket_id = 'import-sheets'
    AND o.created_at < now() - interval '1 hour'
    AND NOT EXISTS (SELECT 1 FROM public.import_sheets s WHERE s.file_path = o.name)
  ORDER BY o.created_at
  LIMIT greatest(1, least(p_limit, 500));
$$;

REVOKE ALL ON FUNCTION public.import_sheet_orphan_paths(INT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.import_sheet_orphan_paths(INT) TO service_role;

-- ---------------------------------------------------------------------------------------------
-- Deleting a client deletes the saved client sheets they were imported from, so their details
-- aren't kept anywhere, and Import again can't bring them back. The files go with the next
-- clean-up (import_sheet_orphan_paths).
CREATE OR REPLACE FUNCTION public.import_sheets_follow_client_delete()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  DELETE FROM import_sheets s
  WHERE s.tenant_id = OLD.tenant_id
    AND s.id IN (
      SELECT b.sheet_id
      FROM import_sheet_batches b
      JOIN client_import_people cip ON cip.batch_id = b.batch_id
      WHERE b.batch_kind = 'clients' AND cip.person_id = OLD.id
    );
  RETURN OLD;
END;
$$;

REVOKE ALL ON FUNCTION public.import_sheets_follow_client_delete() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS import_sheets_follow_client_delete ON people;
CREATE TRIGGER import_sheets_follow_client_delete
  BEFORE DELETE ON people
  FOR EACH ROW EXECUTE FUNCTION public.import_sheets_follow_client_delete();
