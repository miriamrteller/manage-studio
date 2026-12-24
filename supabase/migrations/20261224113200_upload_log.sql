-- =============================================================================
-- 20261224113200: Upload log — one record for every upload a studio starts
-- (owner, 24 Dec 2026: "we need a way to track any issue with uploads so we can
-- always find what was wrong and what the bug was").
--
--   * upload_log — one row per upload attempt (a spreadsheet chosen on an import
--     page, later: receipt photos, payment screenshots, gallery email photos).
--     The browser keeps the steps locally as they happen and sends them with
--     log_upload(), so a problem that never reached the server (file unreadable,
--     the page closed halfway, the network dropped) is still recorded the next
--     time the app can reach us.
--   * Never personal data: no names, emails, phones, amounts, cell contents or
--     file names. Rows are row numbers with a reason. The sheet itself, when it
--     was kept, is in the private saved-sheets store (saved_sheet_id).
--   * Only the platform owner (super_admin) reads it. Studios cannot read it.
--     A studio admin can only add to their own studio's attempts, through
--     log_upload(), which takes the studio from the caller's own profile.
--
-- No Edge Function (the project is at the Edge Function limit).
-- ADDITIVE MIGRATION: new objects only.
-- =============================================================================

CREATE TABLE upload_log (
  id             UUID        PRIMARY KEY,
  tenant_id      UUID        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_id        UUID        REFERENCES user_profiles(id) ON DELETE SET NULL,
  kind           TEXT        NOT NULL CHECK (kind IN (
                               'client_sheet', 'money_sheet', 'mixed_sheet', 'receipt_photo',
                               'payment_screenshot', 'gallery_email_photo', 'other')),
  outcome        TEXT        NOT NULL DEFAULT 'in_progress' CHECK (outcome IN (
                               'in_progress', 'done', 'done_with_rows_left_out',
                               'failed', 'given_up')),
  last_step      TEXT        CHECK (last_step IS NULL OR length(last_step) <= 40),
  file_type      TEXT        CHECK (file_type IS NULL OR length(file_type) <= 20),
  file_size_kb   INT         CHECK (file_size_kb IS NULL OR file_size_kb >= 0),
  rows_total     INT         CHECK (rows_total IS NULL OR rows_total >= 0),
  rows_saved     INT         CHECK (rows_saved IS NULL OR rows_saved >= 0),
  rows_left_out  INT         CHECK (rows_left_out IS NULL OR rows_left_out >= 0),
  left_out       JSONB       NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(left_out) = 'array'),
  shown_message  TEXT        CHECK (shown_message IS NULL OR length(shown_message) <= 500),
  error_message  TEXT        CHECK (error_message IS NULL OR length(error_message) <= 500),
  error_code     TEXT        CHECK (error_code IS NULL OR length(error_code) <= 40),
  steps          JSONB       NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(steps) = 'array'),
  app_version    TEXT        CHECK (app_version IS NULL OR length(app_version) <= 60),
  browser        TEXT        CHECK (browser IS NULL OR length(browser) <= 200),
  route          TEXT        CHECK (route IS NULL OR length(route) <= 200),
  saved_sheet_id UUID,
  batch_id       UUID,
  started_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
COMMENT ON TABLE upload_log IS
  'One row per upload attempt (sheets, photos, screenshots): how far it got, what was shown, the technical error. No personal data. Read only by the platform owner; written only through log_upload().';
COMMENT ON COLUMN upload_log.steps IS
  'Steps in order: [{step, at, ok, note}] e.g. file_read, columns_matched, check, save, batch_3. Notes are counts and reasons, never cell contents.';
COMMENT ON COLUMN upload_log.left_out IS
  'Rows that were not saved: [{row, reason}] with the sheet row number and a reason code. At most 200 entries.';
COMMENT ON COLUMN upload_log.saved_sheet_id IS
  'The sheet kept privately by "Saved sheets", when there is one (no foreign key: that sheet is deleted after 30 days, the log entry stays).';

CREATE INDEX idx_upload_log_started ON upload_log(started_at DESC);
CREATE INDEX idx_upload_log_tenant ON upload_log(tenant_id, started_at DESC);
CREATE INDEX idx_upload_log_problems ON upload_log(started_at DESC)
  WHERE outcome IN ('failed', 'given_up', 'done_with_rows_left_out');
CREATE INDEX idx_upload_log_user ON upload_log(user_id) WHERE user_id IS NOT NULL;

ALTER TABLE upload_log ENABLE ROW LEVEL SECURITY;
CREATE POLICY upload_log_super_admin_select ON upload_log FOR SELECT USING (is_super_admin());
GRANT SELECT ON TABLE upload_log TO authenticated;
GRANT ALL ON TABLE upload_log TO service_role;

-- ---------------------------------------------------------------------------
-- log_upload(): add or update one attempt. Called by the browser; never raises
-- for bad input (recording must never show an error on an upload), it just
-- returns false.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.upload_log_clean_text(p_text TEXT, p_max INT)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  -- Second line of defence after the browser's own scrubbing: emails, phones,
  -- Postgres "Key (x)=(value)" details.
  SELECT NULLIF(left(
    regexp_replace(
      regexp_replace(
        regexp_replace(coalesce(p_text, ''),
          '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}', '[email]', 'g'),
        '\+?\d[\d\s().-]{7,}\d', '[phone]', 'g'),
      'Key \(([^)]*)\)=\([^)]*\)', 'Key (\1)=[value]', 'g'),
    p_max), '');
$$;

CREATE OR REPLACE FUNCTION public.log_upload(p_attempt_id UUID, p_entry JSONB)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tenant UUID;
  v_user   UUID := auth.uid();
  v_owner  UUID;
  v_owner_tenant UUID;
  v_kind   TEXT := p_entry->>'kind';
  v_outcome TEXT := coalesce(p_entry->>'outcome', 'in_progress');
  v_steps  JSONB;
  v_left   JSONB;
BEGIN
  IF v_user IS NULL OR p_attempt_id IS NULL OR jsonb_typeof(p_entry) IS DISTINCT FROM 'object' THEN
    RETURN false;
  END IF;

  SELECT tenant_id INTO v_tenant FROM user_profiles
   WHERE id = v_user AND ('tenant_admin' = ANY(role) OR 'super_admin' = ANY(role));
  IF v_tenant IS NULL THEN RETURN false; END IF;

  IF v_kind IS NULL OR v_kind NOT IN ('client_sheet', 'money_sheet', 'mixed_sheet', 'receipt_photo',
       'payment_screenshot', 'gallery_email_photo', 'other') THEN
    v_kind := 'other';
  END IF;
  IF v_outcome NOT IN ('in_progress', 'done', 'done_with_rows_left_out', 'failed', 'given_up') THEN
    v_outcome := 'in_progress';
  END IF;

  -- Steps: keep the last 100, each only {step, at, ok, note} with short text.
  SELECT coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
           'step', left(s->>'step', 40),
           'at',   left(s->>'at', 40),
           'ok',   CASE WHEN jsonb_typeof(s->'ok') = 'boolean' THEN s->'ok' END,
           'note', upload_log_clean_text(s->>'note', 300)))
         ORDER BY ord), '[]'::jsonb)
    INTO v_steps
    FROM (SELECT s, ord FROM jsonb_array_elements(
            CASE WHEN jsonb_typeof(p_entry->'steps') = 'array' THEN p_entry->'steps' ELSE '[]'::jsonb END)
            WITH ORDINALITY AS t(s, ord)
          WHERE jsonb_typeof(s) = 'object'
          ORDER BY ord DESC LIMIT 100) last_steps;

  -- Rows left out: row number + reason code only, at most 200.
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'row', (r->>'row')::int,
           -- A reason is a code (no_name, repeat, already_a_client); anything else is 'other'.
           'reason', CASE WHEN (r->>'reason') ~ '^[a-z0-9_]{1,40}$' THEN r->>'reason' ELSE 'other' END)
         ORDER BY ord), '[]'::jsonb)
    INTO v_left
    FROM (SELECT r, ord FROM jsonb_array_elements(
            CASE WHEN jsonb_typeof(p_entry->'left_out') = 'array' THEN p_entry->'left_out' ELSE '[]'::jsonb END)
            WITH ORDINALITY AS t(r, ord)
          WHERE jsonb_typeof(r) = 'object' AND (r->>'row') ~ '^\d{1,7}$'
          ORDER BY ord LIMIT 200) first_rows;

  SELECT user_id, tenant_id INTO v_owner, v_owner_tenant FROM upload_log WHERE id = p_attempt_id;
  IF FOUND AND (v_owner_tenant <> v_tenant OR v_owner IS DISTINCT FROM v_user) THEN
    RETURN false; -- someone else's attempt: never touched
  END IF;

  INSERT INTO upload_log AS u (
    id, tenant_id, user_id, kind, outcome, last_step, file_type, file_size_kb,
    rows_total, rows_saved, rows_left_out, left_out, shown_message, error_message,
    error_code, steps, app_version, browser, route, saved_sheet_id, batch_id, started_at, updated_at)
  VALUES (
    p_attempt_id, v_tenant, v_user, v_kind, v_outcome,
    left(p_entry->>'last_step', 40),
    left(lower(regexp_replace(coalesce(p_entry->>'file_type', ''), '[^A-Za-z0-9]', '', 'g')), 20),
    CASE WHEN (p_entry->>'file_size_kb') ~ '^\d{1,9}$' THEN (p_entry->>'file_size_kb')::int END,
    CASE WHEN (p_entry->>'rows_total') ~ '^\d{1,7}$' THEN (p_entry->>'rows_total')::int END,
    CASE WHEN (p_entry->>'rows_saved') ~ '^\d{1,7}$' THEN (p_entry->>'rows_saved')::int END,
    CASE WHEN (p_entry->>'rows_left_out') ~ '^\d{1,7}$' THEN (p_entry->>'rows_left_out')::int END,
    v_left,
    upload_log_clean_text(p_entry->>'shown_message', 500),
    upload_log_clean_text(p_entry->>'error_message', 500),
    left(p_entry->>'error_code', 40),
    v_steps,
    left(p_entry->>'app_version', 60),
    left(p_entry->>'browser', 200),
    left(p_entry->>'route', 200),
    CASE WHEN (p_entry->>'saved_sheet_id') ~* '^[0-9a-f-]{36}$' THEN (p_entry->>'saved_sheet_id')::uuid END,
    CASE WHEN (p_entry->>'batch_id') ~* '^[0-9a-f-]{36}$' THEN (p_entry->>'batch_id')::uuid END,
    CASE WHEN (p_entry->>'started_at') ~ '^\d{4}-\d\d-\d\dT' THEN
      least(now(), greatest(now() - interval '30 days', (p_entry->>'started_at')::timestamptz)) ELSE now() END,
    now())
  ON CONFLICT (id) DO UPDATE SET
    outcome        = EXCLUDED.outcome,
    last_step      = coalesce(EXCLUDED.last_step, u.last_step),
    file_type      = coalesce(NULLIF(EXCLUDED.file_type, ''), u.file_type),
    file_size_kb   = coalesce(EXCLUDED.file_size_kb, u.file_size_kb),
    rows_total     = coalesce(EXCLUDED.rows_total, u.rows_total),
    rows_saved     = coalesce(EXCLUDED.rows_saved, u.rows_saved),
    rows_left_out  = coalesce(EXCLUDED.rows_left_out, u.rows_left_out),
    left_out       = CASE WHEN jsonb_array_length(EXCLUDED.left_out) > 0 THEN EXCLUDED.left_out ELSE u.left_out END,
    shown_message  = coalesce(EXCLUDED.shown_message, u.shown_message),
    error_message  = coalesce(EXCLUDED.error_message, u.error_message),
    error_code     = coalesce(EXCLUDED.error_code, u.error_code),
    steps          = CASE WHEN jsonb_array_length(EXCLUDED.steps) >= jsonb_array_length(u.steps) THEN EXCLUDED.steps ELSE u.steps END,
    app_version    = coalesce(EXCLUDED.app_version, u.app_version),
    browser        = coalesce(EXCLUDED.browser, u.browser),
    route          = coalesce(EXCLUDED.route, u.route),
    saved_sheet_id = coalesce(EXCLUDED.saved_sheet_id, u.saved_sheet_id),
    batch_id       = coalesce(EXCLUDED.batch_id, u.batch_id),
    updated_at     = now();
  RETURN true;
EXCEPTION WHEN OTHERS THEN
  RETURN false; -- recording never shows an error
END;
$$;

REVOKE ALL ON FUNCTION public.upload_log_clean_text(TEXT, INT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.upload_log_clean_text(TEXT, INT) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.log_upload(UUID, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.log_upload(UUID, JSONB) TO authenticated, service_role;
