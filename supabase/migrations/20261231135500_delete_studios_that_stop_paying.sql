-- =============================================================================
-- Deleting studios that stop paying (owner, 31 Dec 2026; rule: packages/shared/src/studioDeletion.ts)
--
-- A studio that stopped paying (a trial that ended without a plan, a cancelled plan that ran out,
-- or a card declined on every try) is emailed its files and then deleted: 90 days after it stopped,
-- 120 for a studio that paid us and whose card stopped working. It is closed on the day only if
-- the email with its files was delivered; paying in the next 48 hours opens everything again; then
-- every row and file of the studio goes and its web address is free for someone else.
--
-- * Never deleted on its own (private.studio_deletion_hold): HQ; a studio on the Keep list; studios
--   OpalSwift set up (not self-serve sign-up); a running plan or free time; a studio that issued a
--   real receipt or took a real card payment (held for the platform owner); a studio that existed
--   before this was switched on (no notice is sent: the owner decides); a studio whose files email
--   wasn't delivered.
-- * Kept after deletion: OpalSwift's own billing (studio_subscriptions without the card,
--   platform_* tables) for the tax years, the security logs (audit_log, platform_access_log, 24
--   months), the proof of what was sent (studio_files), the deletion log (studio_deletions, no
--   names or emails) and the tenants row itself, emptied, as a marker of the freed address.
-- * The files are made by the daily GitHub workflow studio-files.yml (an Edge Function has 2 s of
--   CPU): a password-locked ZIP for the studio and one copy encrypted to OpalSwift's backup key.
-- * Off switch: platform_billing_settings.studio_deletion_on (on: owner, 31 Dec 2026, "turn it on").
--
-- To undo: drop the new tables, functions and columns, and put back the five delete guards as in
-- the migrations they came from (payments, expenses, waiver_evidence, quotes, quote_lines).
-- =============================================================================

SET lock_timeout = '10s';

-- ---------------------------------------------------------------------------
-- 1. Switch, and the day the rule started (studios older than this are never deleted on their own)
-- ---------------------------------------------------------------------------
ALTER TABLE platform_billing_settings
  ADD COLUMN IF NOT EXISTS studio_deletion_on BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS studio_deletion_from TIMESTAMPTZ NOT NULL DEFAULT now();

ALTER TABLE tenants
  ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
-- Readable by signed-in users like every other tenants column (column grants, see the pause migration).
GRANT SELECT (deleted_at) ON TABLE public.tenants TO authenticated;
COMMENT ON COLUMN tenants.deleted_at IS
  'Set when the studio was deleted for good: the row stays, emptied, for OpalSwift''s billing and the security log.';

-- ---------------------------------------------------------------------------
-- 2. Tables
-- ---------------------------------------------------------------------------
-- Where each studio is on the way (one row per time it stopped paying).
CREATE TABLE IF NOT EXISTS studio_deletion_steps (
  tenant_id     UUID PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
  stopped_at    TIMESTAMPTZ NOT NULL,
  -- email1/email2/email3/email4 and password2/password4: when each was sent and whether delivered.
  sent          JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(sent) = 'object'),
  closed_at     TIMESTAMPTZ,
  held          TEXT CHECK (held IS NULL OR held IN ('not_delivered')),
  held_told_at  TIMESTAMPTZ,
  -- The platform owner checked in Takbull that nothing was paid: payments and cards from before
  -- this no longer hold the studio (platform_studio_nothing_paid).
  payment_checked_at TIMESTAMPTZ,
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Studios the platform owner keeps (test and example studios, or any she chooses).
CREATE TABLE IF NOT EXISTS studio_deletion_keep (
  tenant_id  UUID PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
  kept_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  kept_by    UUID
);

-- The files made for a studio, and the proof of what was sent (kept after deletion).
CREATE TABLE IF NOT EXISTS studio_files (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      UUID NOT NULL REFERENCES tenants(id),
  kind           TEXT NOT NULL CHECK (kind IN ('warning', 'closing')),
  stopped_at     TIMESTAMPTZ NOT NULL,
  made_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  zip_path       TEXT NOT NULL,
  zip_bytes      BIGINT NOT NULL CHECK (zip_bytes > 0),
  zip_sha256     TEXT NOT NULL,
  -- Every file inside: name, size and fingerprint.
  manifest       JSONB NOT NULL CHECK (jsonb_typeof(manifest) = 'array'),
  password_enc   BYTEA NOT NULL,
  copy_path      TEXT NOT NULL,
  copy_sha256    TEXT NOT NULL,
  -- The copy was checked to be encrypted to OpalSwift's backup key, and a test copy opened.
  copy_checked   BOOLEAN NOT NULL,
  link_token_hash TEXT NOT NULL UNIQUE,
  link_ends_at   TIMESTAMPTZ NOT NULL,
  file_deleted_at TIMESTAMPTZ,
  copy_deleted_at TIMESTAMPTZ,
  sent_at        TIMESTAMPTZ,
  sent_to        TEXT[],
  delivered      BOOLEAN,
  UNIQUE (tenant_id, stopped_at, kind)
);
CREATE INDEX IF NOT EXISTS studio_files_tenant ON studio_files (tenant_id, made_at DESC);

-- Each code asked for and each download of a studio's files (kept with the proof).
CREATE TABLE IF NOT EXISTS studio_files_events (
  id        BIGSERIAL PRIMARY KEY,
  files_id  UUID NOT NULL REFERENCES studio_files(id),
  at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  kind      TEXT NOT NULL CHECK (kind IN ('code_sent', 'code_wrong', 'download', 'copy_download')),
  code_hash TEXT,
  code_ends_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS studio_files_events_files ON studio_files_events (files_id, at DESC);

-- Each studio deleted: no names or emails.
CREATE TABLE IF NOT EXISTS studio_deletions (
  tenant_id   UUID PRIMARY KEY REFERENCES tenants(id),
  subdomain   TEXT NOT NULL,
  reason      TEXT NOT NULL CHECK (reason IN ('trial', 'cancelled', 'unpaid')),
  stopped_at  TIMESTAMPTZ NOT NULL,
  deleted_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  rows_deleted INTEGER NOT NULL,
  files_to_delete INTEGER NOT NULL,
  files_deleted_at TIMESTAMPTZ,
  -- Its own web address at Cloudflare (hostname ids), taken off after the deletion.
  custom_domain_ids TEXT[] NOT NULL DEFAULT '{}'
);
CREATE INDEX IF NOT EXISTS studio_deletions_subdomain ON studio_deletions (subdomain);

-- Inside private.purge_studio only: lets the delete guards pass for that one studio.
CREATE TABLE IF NOT EXISTS private.studio_purge_marks (
  tenant_id UUID NOT NULL,
  txid      BIGINT NOT NULL,
  PRIMARY KEY (tenant_id, txid)
);
REVOKE ALL ON private.studio_purge_marks FROM PUBLIC, anon, authenticated;

-- Only the platform owner reads these; the daily job uses the service role.
ALTER TABLE studio_deletion_steps ENABLE ROW LEVEL SECURITY;
ALTER TABLE studio_deletion_keep ENABLE ROW LEVEL SECURITY;
ALTER TABLE studio_files ENABLE ROW LEVEL SECURITY;
ALTER TABLE studio_files_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE studio_deletions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON studio_deletion_steps, studio_deletion_keep, studio_files, studio_files_events, studio_deletions FROM anon, authenticated;
DROP POLICY IF EXISTS studio_deletions_platform_read ON studio_deletions;
CREATE POLICY studio_deletions_platform_read ON studio_deletions FOR SELECT TO authenticated USING (coalesce(is_super_admin(), false));
GRANT SELECT ON studio_deletions TO authenticated;

-- Private buckets, no policies: only the service role reaches them.
INSERT INTO storage.buckets (id, name, public) VALUES ('studio-files', 'studio-files', false)
ON CONFLICT (id) DO NOTHING;
INSERT INTO storage.buckets (id, name, public) VALUES ('studio-copies', 'studio-copies', false)
ON CONFLICT (id) DO NOTHING;

-- ---------------------------------------------------------------------------
-- 3. The rule
-- ---------------------------------------------------------------------------
-- Days from day 0 to closing: the same numbers as closeAfterDays in studioDeletion.ts.
CREATE OR REPLACE FUNCTION private.studio_deletion_close_days(p_reason TEXT, p_paid_before BOOLEAN)
RETURNS INTEGER
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  SELECT 90 + CASE WHEN p_reason = 'unpaid' AND p_paid_before THEN 30 ELSE 0 END;
$$;
REVOKE ALL ON FUNCTION private.studio_deletion_close_days(TEXT, BOOLEAN) FROM PUBLIC, anon, authenticated;

-- When the studio stopped paying and why (stoppedPayingAt + planEndReason in platformPlan.ts),
-- or nothing while a trial, free time or a plan runs.
CREATE OR REPLACE FUNCTION private.studio_stopped(p_tenant_id UUID, OUT stopped_at TIMESTAMPTZ, OUT reason TEXT, OUT paid_before BOOLEAN)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_trial  TIMESTAMPTZ;
  v_ended  DATE := private.studio_plan_ended_on(p_tenant_id);
  v_plan   TIMESTAMPTZ;
  v_sub    studio_subscriptions%ROWTYPE;
BEGIN
  SELECT trial_ends_at INTO v_trial FROM tenants WHERE id = p_tenant_id;
  SELECT * INTO v_sub FROM studio_subscriptions WHERE tenant_id = p_tenant_id;
  paid_before := EXISTS (SELECT 1 FROM platform_payments p WHERE p.tenant_id = p_tenant_id AND p.status = 'succeeded');
  IF v_ended IS NULL AND v_sub.card_last4 IS NOT NULL THEN
    RETURN;  -- a running plan
  END IF;
  IF v_sub.free_until IS NOT NULL AND v_sub.free_until >= (now() AT TIME ZONE 'Asia/Jerusalem')::date THEN
    RETURN;  -- free time OpalSwift gave
  END IF;
  IF v_ended IS NOT NULL THEN
    v_plan := ((v_ended + 1)::timestamp AT TIME ZONE 'Asia/Jerusalem');
    reason := CASE WHEN v_sub.cancel_at_period_end THEN 'cancelled' ELSE 'unpaid' END;
  ELSE
    reason := 'trial';
  END IF;
  IF v_trial IS NOT NULL AND v_trial > now() THEN
    stopped_at := NULL; reason := NULL;
    RETURN;  -- the trial is still running
  END IF;
  stopped_at := GREATEST(v_trial, v_plan);
  IF stopped_at IS NULL THEN reason := NULL; END IF;
END;
$$;
REVOKE ALL ON FUNCTION private.studio_stopped(UUID) FROM PUBLIC, anon, authenticated;

-- Why this studio is never deleted on its own (DELETION_HOLDS in studioDeletion.ts), or NULL.
CREATE OR REPLACE FUNCTION private.studio_deletion_hold(p_tenant_id UUID)
RETURNS TEXT
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  t   tenants%ROWTYPE;
  s   RECORD;
  v_from TIMESTAMPTZ;
  v_checked TIMESTAMPTZ;
BEGIN
  SELECT * INTO t FROM tenants WHERE id = p_tenant_id;
  IF NOT FOUND OR t.deleted_at IS NOT NULL THEN RETURN 'hq'; END IF;
  IF t.subdomain = 'hq' THEN RETURN 'hq'; END IF;
  IF EXISTS (SELECT 1 FROM studio_deletion_keep k WHERE k.tenant_id = p_tenant_id) THEN RETURN 'kept'; END IF;
  IF t.signup_source IS DISTINCT FROM 'self_serve' THEN RETURN 'set_up_by_opalswift'; END IF;
  s := private.studio_stopped(p_tenant_id);
  IF s.stopped_at IS NULL THEN RETURN 'running_plan'; END IF;
  -- A payment to OpalSwift with no final answer, however old, or a new card not tried yet: it may
  -- have gone through, so nothing is closed or deleted until it is known, or until the platform
  -- owner says nothing was paid (never for one from the last 2 hours).
  SELECT CASE WHEN d.payment_checked_at IS NULL THEN NULL
              ELSE LEAST(d.payment_checked_at, now() - interval '2 hours') END INTO v_checked
    FROM studio_deletion_steps d WHERE d.tenant_id = p_tenant_id;
  v_checked := coalesce(v_checked, '-infinity');
  IF EXISTS (
    SELECT 1 FROM platform_payments p
     WHERE p.tenant_id = p_tenant_id AND p.status = 'pending' AND p.created_at > v_checked
  ) OR EXISTS (
    SELECT 1 FROM platform_setup_purchases q
     WHERE q.tenant_id = p_tenant_id AND q.status = 'pending' AND q.created_at > v_checked
  ) OR EXISTS (
    SELECT 1 FROM platform_setup_offers o
     WHERE o.tenant_id = p_tenant_id AND o.charge_status = 'pending' AND o.updated_at > v_checked
  ) OR EXISTS (
    SELECT 1 FROM platform_card_checks c
     WHERE c.tenant_id = p_tenant_id
       AND ((c.status = 'pending' AND c.created_at > v_checked)
            OR (c.status = 'succeeded' AND c.updated_at > now() - interval '2 hours'))
  ) OR EXISTS (
    SELECT 1 FROM studio_subscriptions u
     WHERE u.tenant_id = p_tenant_id AND u.card_token_enc IS NOT NULL
       AND u.card_saved_at > GREATEST(coalesce(u.last_failed_at, s.stopped_at), v_checked)
  ) THEN RETURN 'payment_waiting'; END IF;
  -- A payment that must be kept (a legal hold, or its keeping time isn't over).
  IF EXISTS (
    SELECT 1 FROM payments p WHERE p.tenant_id = p_tenant_id AND (p.legal_hold OR p.retention_expires_at > now())
  ) THEN RETURN 'must_keep'; END IF;
  -- A real receipt or a real card payment: the platform owner decides.
  IF EXISTS (
    SELECT 1 FROM payments p
     WHERE p.tenant_id = p_tenant_id
       AND (p.external_document_id IS NOT NULL OR p.invoice_issued_at IS NOT NULL OR p.document_pdf_path IS NOT NULL
            OR (p.provider_transaction_id IS NOT NULL AND NOT coalesce(t.payment_provider_sandbox, false)))
  ) THEN RETURN 'took_money'; END IF;
  SELECT studio_deletion_from INTO v_from FROM platform_billing_settings WHERE id;  -- one row, by its key
  -- A studio that existed before deleting was switched on is never deleted on its own (owner,
  -- 31 Dec 2026: no notice is sent, so the platform owner decides for each one).
  IF t.created_at < coalesce(v_from, now()) THEN
    RETURN 'existing';
  END IF;
  IF EXISTS (SELECT 1 FROM studio_deletion_steps d WHERE d.tenant_id = p_tenant_id AND d.held = 'not_delivered') THEN
    RETURN 'not_delivered';
  END IF;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION private.studio_deletion_hold(UUID) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.studio_purge_running(p_tenant_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (SELECT 1 FROM private.studio_purge_marks m WHERE m.tenant_id = p_tenant_id AND m.txid = txid_current());
$$;
REVOKE ALL ON FUNCTION public.studio_purge_running(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.studio_purge_running(UUID) TO anon, authenticated, service_role;

-- Tables that stay when a studio is deleted (OpalSwift's own records and the security logs).
CREATE OR REPLACE FUNCTION private.studio_kept_table(p_table TEXT)
RETURNS BOOLEAN
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  SELECT p_table LIKE 'platform\_%'
      OR p_table IN ('tenants', 'audit_log', 'studio_subscriptions', 'studio_daily_stats',
                     'studio_deletion_steps', 'studio_deletion_keep', 'studio_files', 'studio_deletions');
$$;
REVOKE ALL ON FUNCTION private.studio_kept_table(TEXT) FROM PUBLIC, anon, authenticated;

-- Every table that holds a studio's own rows.
CREATE OR REPLACE FUNCTION private.studio_tables()
RETURNS SETOF TEXT
LANGUAGE sql
STABLE
SET search_path = public
AS $$
  SELECT c.table_name::text
    FROM information_schema.columns c
    JOIN information_schema.tables t ON t.table_schema = c.table_schema AND t.table_name = c.table_name
   WHERE c.table_schema = 'public' AND c.column_name = 'tenant_id' AND t.table_type = 'BASE TABLE'
     AND NOT private.studio_kept_table(c.table_name::text)
   ORDER BY 1;
$$;
REVOKE ALL ON FUNCTION private.studio_tables() FROM PUBLIC, anon, authenticated;

-- The studio's uploaded files: every object whose first folder is the studio's id.
CREATE OR REPLACE FUNCTION private.studio_storage_objects(p_tenant_id UUID)
RETURNS TABLE (bucket_id TEXT, name TEXT, bytes BIGINT)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT o.bucket_id, o.name, coalesce((o.metadata ->> 'size')::bigint, 0)
    FROM storage.objects o
   WHERE (storage.foldername(o.name))[1] = p_tenant_id::text
     AND o.bucket_id NOT IN ('studio-files', 'studio-copies')
   ORDER BY 1, 2;
$$;
REVOKE ALL ON FUNCTION private.studio_storage_objects(UUID) FROM PUBLIC, anon, authenticated;

-- Everything the studio keeps, for its files (secrets left out). Used by studio-files.yml.
CREATE OR REPLACE FUNCTION private.studio_full_export(p_tenant_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_result JSONB := '{}'::jsonb;
  v_rows   JSONB;
  v_drop   TEXT[];
  v_table  TEXT;
BEGIN
  SELECT to_jsonb(t) INTO v_rows FROM tenants t WHERE t.id = p_tenant_id;
  SELECT array_agg(key) INTO v_drop FROM jsonb_object_keys(v_rows) AS key WHERE key LIKE '%\_enc';
  v_result := jsonb_build_object('tenant', v_rows - coalesce(v_drop, ARRAY[]::TEXT[]));
  FOR v_table IN SELECT private.studio_tables() LOOP
    SELECT array_agg(c.column_name::text) INTO v_drop
      FROM information_schema.columns c
     WHERE c.table_schema = 'public' AND c.table_name = v_table
       AND (c.column_name LIKE '%\_enc' OR c.column_name LIKE '%\_hash' OR c.column_name IN ('token', 'secret', 'code'));
    EXECUTE format('SELECT coalesce(jsonb_agg(to_jsonb(x) - $2), ''[]''::jsonb) FROM %I x WHERE x.tenant_id = $1', v_table)
      INTO v_rows USING p_tenant_id, coalesce(v_drop, ARRAY[]::TEXT[]);
    IF v_rows <> '[]'::jsonb THEN
      v_result := v_result || jsonb_build_object(v_table, v_rows);
    END IF;
  END LOOP;
  RETURN jsonb_build_object('exported_at', now(), 'format', 'opalswift-studio-export/v1', 'data', v_result);
END;
$$;
REVOKE ALL ON FUNCTION private.studio_full_export(UUID) FROM PUBLIC, anon, authenticated;

-- studio-files.yml saves what it made. The link token is set by the email that sends it.
CREATE OR REPLACE FUNCTION private.studio_files_save(
  p_tenant_id UUID, p_kind TEXT, p_stopped_at TIMESTAMPTZ, p_zip_path TEXT, p_zip_bytes BIGINT,
  p_zip_sha256 TEXT, p_manifest JSONB, p_password TEXT, p_copy_path TEXT, p_copy_sha256 TEXT,
  p_copy_checked BOOLEAN, p_link_ends_at TIMESTAMPTZ)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_id UUID;
BEGIN
  INSERT INTO studio_files (tenant_id, kind, stopped_at, zip_path, zip_bytes, zip_sha256, manifest,
                            password_enc, copy_path, copy_sha256, copy_checked, link_token_hash, link_ends_at)
  VALUES (p_tenant_id, p_kind, p_stopped_at, p_zip_path, p_zip_bytes, p_zip_sha256, p_manifest,
          pgp_sym_encrypt(p_password, get_app_encryption_key()), p_copy_path, p_copy_sha256, p_copy_checked,
          'unsent:' || gen_random_uuid()::text, p_link_ends_at)
  ON CONFLICT (tenant_id, stopped_at, kind) DO NOTHING
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;
REVOKE ALL ON FUNCTION private.studio_files_save(UUID, TEXT, TIMESTAMPTZ, TEXT, BIGINT, TEXT, JSONB, TEXT, TEXT, TEXT, BOOLEAN, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;

-- The files studio-files.yml should make now: asked for by the daily job (sent.files_wanted).
CREATE OR REPLACE FUNCTION private.studio_files_wanted()
RETURNS TABLE (tenant_id UUID, kind TEXT, stopped_at TIMESTAMPTZ, link_ends_at TIMESTAMPTZ)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT d.tenant_id, w.kind, d.stopped_at, (w.ends)::timestamptz
    FROM studio_deletion_steps d
    CROSS JOIN LATERAL (SELECT d.sent -> 'files_wanted' ->> 'kind' AS kind, d.sent -> 'files_wanted' ->> 'link_ends_at' AS ends) w
    JOIN tenants t ON t.id = d.tenant_id AND t.deleted_at IS NULL
   WHERE w.kind IN ('warning', 'closing')
     AND NOT EXISTS (SELECT 1 FROM studio_files f WHERE f.tenant_id = d.tenant_id AND f.stopped_at = d.stopped_at AND f.kind = w.kind)
   ORDER BY 1;
$$;
REVOKE ALL ON FUNCTION private.studio_files_wanted() FROM PUBLIC, anon, authenticated;

-- Files whose link has ended, and copies past their 13 months: studio-files.yml deletes them.
CREATE OR REPLACE FUNCTION private.studio_files_expired()
RETURNS TABLE (id UUID, what TEXT, path TEXT)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT f.id, 'file', f.zip_path FROM studio_files f
   WHERE f.file_deleted_at IS NULL AND f.link_ends_at < now()
  UNION ALL
  SELECT f.id, 'copy', f.copy_path FROM studio_files f
    JOIN studio_deletions d ON d.tenant_id = f.tenant_id
   WHERE f.copy_deleted_at IS NULL AND d.deleted_at + interval '13 months' < now()
  UNION ALL
  -- One copy only: once the studio is deleted, the 7-day copy goes and the closing copy stays.
  SELECT f.id, 'copy', f.copy_path FROM studio_files f
    JOIN studio_deletions d ON d.tenant_id = f.tenant_id
   WHERE f.copy_deleted_at IS NULL AND f.kind = 'warning'
     AND EXISTS (SELECT 1 FROM studio_files c WHERE c.tenant_id = f.tenant_id AND c.kind = 'closing'
                   AND c.copy_checked AND c.copy_deleted_at IS NULL)
  UNION ALL
  -- A studio that paid and came back: its copy isn't needed once its files link has ended.
  SELECT f.id, 'copy', f.copy_path FROM studio_files f
    JOIN tenants t ON t.id = f.tenant_id AND t.deleted_at IS NULL
   WHERE f.copy_deleted_at IS NULL AND f.link_ends_at < now()
     AND NOT EXISTS (SELECT 1 FROM studio_deletion_steps d WHERE d.tenant_id = f.tenant_id AND d.stopped_at = f.stopped_at);
$$;
REVOKE ALL ON FUNCTION private.studio_files_expired() FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4. For the daily job (service role)
-- ---------------------------------------------------------------------------
-- Every studio that stopped paying or is on its way: what the job needs to decide the next step.
CREATE OR REPLACE FUNCTION public.studio_deletion_due()
RETURNS TABLE (tenant_id UUID, name TEXT, language TEXT, stopped_at TIMESTAMPTZ, reason TEXT, paid_before BOOLEAN,
               hold TEXT, steps JSONB, files JSONB, switched_on BOOLEAN)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT t.id, t.name, t.language_default, s.stopped_at, s.reason, s.paid_before,
         private.studio_deletion_hold(t.id),
         (SELECT to_jsonb(d) FROM studio_deletion_steps d WHERE d.tenant_id = t.id),
         (SELECT coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'kind', f.kind, 'stopped_at', f.stopped_at,
                    'zip_path', f.zip_path, 'zip_bytes', f.zip_bytes, 'link_ends_at', f.link_ends_at,
                    'copy_checked', f.copy_checked, 'sent_at', f.sent_at, 'delivered', f.delivered) ORDER BY f.made_at), '[]'::jsonb)
            FROM studio_files f WHERE f.tenant_id = t.id AND f.file_deleted_at IS NULL),
         coalesce(b.studio_deletion_on, false)
    FROM tenants t
    LEFT JOIN LATERAL (SELECT * FROM platform_billing_settings LIMIT 1) b ON true
    CROSS JOIN LATERAL private.studio_stopped(t.id) s
   WHERE t.deleted_at IS NULL
     AND t.subdomain <> 'hq'
     AND (s.stopped_at IS NOT NULL OR EXISTS (SELECT 1 FROM studio_deletion_steps d WHERE d.tenant_id = t.id));
$$;
REVOKE ALL ON FUNCTION public.studio_deletion_due() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.studio_deletion_due() TO service_role;

-- The password of a studio's files, for the email that sends it.
CREATE OR REPLACE FUNCTION public.studio_files_password(p_files_id UUID)
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, extensions
AS $$
  SELECT pgp_sym_decrypt(f.password_enc, get_app_encryption_key()) FROM studio_files f WHERE f.id = p_files_id;
$$;
REVOKE ALL ON FUNCTION public.studio_files_password(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.studio_files_password(UUID) TO service_role;

-- Close the studio, only when everything allows it. Returns whether it closed.
CREATE OR REPLACE FUNCTION public.studio_deletion_close(p_tenant_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  d  studio_deletion_steps%ROWTYPE;
  s  RECORD;
BEGIN
  IF NOT coalesce((SELECT studio_deletion_on FROM platform_billing_settings LIMIT 1), false) THEN RETURN false; END IF;
  IF private.studio_deletion_hold(p_tenant_id) IS NOT NULL THEN RETURN false; END IF;
  SELECT * INTO d FROM studio_deletion_steps WHERE tenant_id = p_tenant_id FOR UPDATE;
  IF NOT FOUND OR d.closed_at IS NOT NULL THEN RETURN false; END IF;
  s := private.studio_stopped(p_tenant_id);
  IF s.stopped_at IS NULL OR d.stopped_at < s.stopped_at THEN RETURN false; END IF;
  IF coalesce((d.sent -> 'email2' ->> 'delivered')::boolean, false) IS NOT TRUE THEN RETURN false; END IF;
  IF d.sent -> 'email3' IS NULL THEN RETURN false; END IF;
  IF now() < d.stopped_at + make_interval(days => private.studio_deletion_close_days(s.reason, s.paid_before)) THEN RETURN false; END IF;
  -- Always the full 7 days after the files email, and the last day after the 1-day email.
  IF now() < (d.sent -> 'email2' ->> 'at')::timestamptz + interval '7 days'
     OR now() < (d.sent -> 'email3' ->> 'at')::timestamptz + interval '1 day' THEN RETURN false; END IF;
  UPDATE studio_deletion_steps SET closed_at = now(), updated_at = now() WHERE tenant_id = p_tenant_id;
  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.studio_deletion_close(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.studio_deletion_close(UUID) TO service_role;

-- Delete the studio for good. All or nothing: every check again, every row, then the emptied
-- tenants row. Returns the uploaded files to remove through the Storage API.
CREATE OR REPLACE FUNCTION public.studio_deletion_purge(p_tenant_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  d        studio_deletion_steps%ROWTYPE;
  s        RECORD;
  v_files  JSONB;
  v_users  UUID[];
  v_left   TEXT[];
  v_prev   TEXT[] := ARRAY[]::TEXT[];
  v_table  TEXT;
  v_count  BIGINT;
  v_total  BIGINT := 0;
  v_pass   INTEGER := 0;
  v_sub    TEXT;
  v_col    RECORD;
  v_set    TEXT[] := ARRAY[]::TEXT[];
  v_shared UUID[];
  v_domains TEXT[];
BEGIN
  IF NOT coalesce((SELECT studio_deletion_on FROM platform_billing_settings LIMIT 1), false) THEN
    RAISE EXCEPTION 'studio deletion is switched off';
  END IF;
  -- A payment saved at the same moment waits for this, then finds the studio deleted, or this
  -- waits for the payment and then finds the studio paying.
  PERFORM 1 FROM tenants WHERE id = p_tenant_id FOR UPDATE;
  PERFORM 1 FROM studio_subscriptions WHERE tenant_id = p_tenant_id FOR UPDATE;
  SELECT * INTO d FROM studio_deletion_steps WHERE tenant_id = p_tenant_id FOR UPDATE;
  IF NOT FOUND OR d.closed_at IS NULL THEN RAISE EXCEPTION 'this studio is not closed'; END IF;
  IF private.studio_deletion_hold(p_tenant_id) IS NOT NULL THEN
    RAISE EXCEPTION 'this studio is held: %', private.studio_deletion_hold(p_tenant_id);
  END IF;
  s := private.studio_stopped(p_tenant_id);
  IF s.stopped_at IS NULL OR d.stopped_at < s.stopped_at THEN RAISE EXCEPTION 'this studio is paying again'; END IF;
  IF coalesce((d.sent -> 'email4' ->> 'delivered')::boolean, false) IS NOT TRUE
     OR (d.sent -> 'email4' ->> 'at')::timestamptz + interval '48 hours' > now() THEN
    RAISE EXCEPTION 'the 48 hours after the closing email have not passed';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM studio_files f WHERE f.tenant_id = p_tenant_id AND f.stopped_at = d.stopped_at
                    AND f.kind = 'closing' AND f.copy_checked AND f.delivered) THEN
    RAISE EXCEPTION 'no checked copy of the closing files';
  END IF;

  SELECT coalesce(jsonb_agg(jsonb_build_array(o.bucket_id, o.name)), '[]'::jsonb) INTO v_files
    FROM private.studio_storage_objects(p_tenant_id) o;
  SELECT subdomain INTO v_sub FROM tenants WHERE id = p_tenant_id;
  -- Logins that belong only to this studio (each studio has its own; an older shared one stays).
  SELECT array_agg(up.id) INTO v_users FROM user_profiles up
   WHERE up.tenant_id = p_tenant_id
     AND NOT EXISTS (SELECT 1 FROM people p WHERE p.user_profile_id = up.id AND p.tenant_id <> p_tenant_id);
  SELECT coalesce(array_agg(up.id), ARRAY[]::UUID[]) INTO v_shared FROM user_profiles up
   WHERE up.tenant_id = p_tenant_id AND NOT (up.id = ANY (coalesce(v_users, ARRAY[]::UUID[])));

  SELECT coalesce(array_agg(c.cf_hostname_id), '{}') INTO v_domains
    FROM tenant_custom_domains c WHERE c.tenant_id = p_tenant_id AND c.cf_hostname_id IS NOT NULL;

  INSERT INTO private.studio_purge_marks (tenant_id, txid) VALUES (p_tenant_id, txid_current());

  -- OpalSwift's kept records that point at this studio's rows (the security log's "who", a bug
  -- notice's feedback) keep the record and lose the pointer, as a deleted login does.
  FOR v_col IN
    SELECT c.conrelid::regclass::text AS tbl, a.attname::text AS col, c.confrelid::regclass::text AS ref, b.attname::text AS refcol
      FROM pg_constraint c
      JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
      JOIN pg_attribute b ON b.attrelid = c.confrelid AND b.attnum = c.confkey[1]
     WHERE c.contype = 'f' AND cardinality(c.conkey) = 1 AND NOT a.attnotnull AND c.confdeltype IN ('a', 'r')
       AND c.connamespace = 'public'::regnamespace
       AND private.studio_kept_table(c.conrelid::regclass::text)
       AND c.confrelid::regclass::text IN (SELECT private.studio_tables())
  LOOP
    EXECUTE format('UPDATE %I SET %I = NULL WHERE %I IN (SELECT %I FROM %I WHERE tenant_id = $1)%s',
                   v_col.tbl, v_col.col, v_col.col, v_col.refcol, v_col.ref,
                   CASE WHEN v_col.ref = 'user_profiles' THEN ' AND NOT (' || quote_ident(v_col.col) || ' = ANY ($2))' ELSE '' END)
      USING p_tenant_id, v_shared;
  END LOOP;

  -- Children first: a table that is still referenced waits for the next pass.
  LOOP
    v_pass := v_pass + 1;
    v_left := ARRAY[]::TEXT[];
    FOR v_table IN SELECT private.studio_tables() LOOP
      BEGIN
        -- A login this studio shares with another stays (it belongs to the other studio too).
        EXECUTE format('DELETE FROM %I WHERE tenant_id = $1%s', v_table,
                       CASE WHEN v_table = 'user_profiles' THEN ' AND NOT (id = ANY ($2))' ELSE '' END)
          USING p_tenant_id, v_shared;
        GET DIAGNOSTICS v_count = ROW_COUNT;
        v_total := v_total + v_count;
      EXCEPTION WHEN foreign_key_violation THEN
        v_left := v_left || v_table;
      END;
    END LOOP;
    EXIT WHEN cardinality(v_left) = 0;
    IF v_pass >= 25 THEN
      RAISE EXCEPTION 'could not delete every row: %', array_to_string(v_left, ', ');
    END IF;
    -- Rows that point at each other (a client and their account): empty the links between the
    -- tables still left, where a link may be empty, and go round again.
    IF v_left = v_prev THEN
      FOR v_col IN
        SELECT c.conrelid::regclass::text AS tbl, a.attname::text AS col
          FROM pg_constraint c
          JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
         WHERE c.contype = 'f' AND cardinality(c.conkey) = 1 AND NOT a.attnotnull
           AND c.connamespace = 'public'::regnamespace
           AND c.conrelid::regclass::text = ANY (v_left) AND c.confrelid::regclass::text = ANY (v_left)
      LOOP
        EXECUTE format('UPDATE %I SET %I = NULL WHERE tenant_id = $1 AND %I IS NOT NULL', v_col.tbl, v_col.col, v_col.col) USING p_tenant_id;
      END LOOP;
    END IF;
    v_prev := v_left;
  END LOOP;

  IF v_users IS NOT NULL THEN
    DELETE FROM auth.users WHERE id = ANY (v_users);
  END IF;

  -- OpalSwift's own billing stays, without the saved card.
  UPDATE studio_subscriptions SET card_token_enc = NULL, card_last4 = NULL, card_expiry = NULL
   WHERE tenant_id = p_tenant_id;
  -- The trial studio's lead in HQ says what happened.
  UPDATE leads SET stage = CASE WHEN stage = 'won' THEN stage ELSE 'lost' END,
                   last_communication_note = 'Studio deleted'
   WHERE id IN (SELECT h.lead_id FROM platform_hq_leads h WHERE h.tenant_id = p_tenant_id);

  -- The tenants row stays for the billing and the security log, emptied: every other column back
  -- to its default or empty; the web address is free for someone else.
  FOR v_col IN
    SELECT a.attname::text AS col, a.atthasdef AS has_default, NOT a.attnotnull AS nullable
      FROM pg_attribute a
     WHERE a.attrelid = 'public.tenants'::regclass AND a.attnum > 0 AND NOT a.attisdropped AND a.attgenerated = ''
       AND a.attname NOT IN ('id', 'created_at', 'signup_source', 'trial_ends_at', 'signup_trial_ends_at', 'name',
                             'subdomain', 'contact_email', 'deleted_at', 'business_preset', 'skin', 'country', 'currency')
  LOOP
    IF v_col.has_default THEN
      v_set := v_set || format('%I = DEFAULT', v_col.col);
    ELSIF v_col.nullable THEN
      v_set := v_set || format('%I = NULL', v_col.col);
    END IF;
  END LOOP;
  EXECUTE format('UPDATE tenants SET %s, name = $2, subdomain = $3, contact_email = $4, deleted_at = now() WHERE id = $1', array_to_string(v_set, ', '))
    USING p_tenant_id, 'Deleted studio', 'deleted-' || replace(p_tenant_id::text, '-', ''), 'deleted@deleted.invalid';

  INSERT INTO studio_deletions (tenant_id, subdomain, reason, stopped_at, rows_deleted, files_to_delete, custom_domain_ids)
  VALUES (p_tenant_id, v_sub, s.reason, d.stopped_at, v_total, jsonb_array_length(v_files), v_domains);

  DELETE FROM private.studio_purge_marks WHERE tenant_id = p_tenant_id;
  RETURN jsonb_build_object('rows', v_total, 'files', v_files, 'domains', to_jsonb(v_domains));
END;
$$;
REVOKE ALL ON FUNCTION public.studio_deletion_purge(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.studio_deletion_purge(UUID) TO service_role;

-- ---------------------------------------------------------------------------
-- 5. The Platform page (platform owner)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.platform_studio_deletions()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM private.platform_owner_only();
  RETURN jsonb_build_object(
    'switched_on', coalesce((SELECT studio_deletion_on FROM platform_billing_settings LIMIT 1), false),
    'studios', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
               'tenant_id', x.tenant_id, 'name', x.name, 'stopped_at', x.stopped_at, 'reason', x.reason,
               'paid_before', x.paid_before,
               'hold', x.hold, 'closed_at', x.steps ->> 'closed_at', 'sent', coalesce(x.steps -> 'sent', '{}'::jsonb),
               'files', x.files) ORDER BY x.stopped_at NULLS LAST)
        FROM public.studio_deletion_due() x), '[]'::jsonb),
    'kept', coalesce((
      SELECT jsonb_agg(jsonb_build_object('tenant_id', t.id, 'name', t.name) ORDER BY t.name)
        FROM studio_deletion_keep k JOIN tenants t ON t.id = k.tenant_id), '[]'::jsonb),
    'deleted', coalesce((
      SELECT jsonb_agg(jsonb_build_object('subdomain', d.subdomain, 'reason', d.reason, 'deleted_at', d.deleted_at) ORDER BY d.deleted_at DESC)
        FROM studio_deletions d), '[]'::jsonb)
  );
END;
$$;
REVOKE ALL ON FUNCTION public.platform_studio_deletions() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.platform_studio_deletions() TO authenticated;

CREATE OR REPLACE FUNCTION public.platform_set_studio_deletion_keep(p_tenant_id UUID, p_keep BOOLEAN)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM private.platform_owner_only();
  IF p_keep THEN
    INSERT INTO studio_deletion_keep (tenant_id, kept_by) VALUES (p_tenant_id, auth.uid()) ON CONFLICT (tenant_id) DO NOTHING;
  ELSE
    DELETE FROM studio_deletion_keep WHERE tenant_id = p_tenant_id;
  END IF;
  INSERT INTO audit_log (tenant_id, actor_id, action, entity_type, entity_id)
  VALUES (p_tenant_id, auth.uid(), CASE WHEN p_keep THEN 'studio_deletion_kept' ELSE 'studio_deletion_unkept' END, 'tenant', p_tenant_id);
END;
$$;
REVOKE ALL ON FUNCTION public.platform_set_studio_deletion_keep(UUID, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.platform_set_studio_deletion_keep(UUID, BOOLEAN) TO authenticated;

CREATE OR REPLACE FUNCTION public.platform_set_studio_deletion(p_on BOOLEAN)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM private.platform_owner_only();
  UPDATE platform_billing_settings SET studio_deletion_on = p_on, updated_at = now();
END;
$$;
REVOKE ALL ON FUNCTION public.platform_set_studio_deletion(BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.platform_set_studio_deletion(BOOLEAN) TO authenticated;


-- The studio's own admin: when it would close (the Trial ended page says the day), or nothing
-- while it is held or paying. The days are worked out on the page with studioDeletion.ts.
CREATE OR REPLACE FUNCTION public.my_studio_deletion()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tenant UUID := private.my_admin_tenant();
  v_hold   TEXT := private.studio_deletion_hold(v_tenant);
  s        RECORD;
  d        studio_deletion_steps%ROWTYPE;
BEGIN
  IF v_hold IS NOT NULL OR NOT coalesce((SELECT studio_deletion_on FROM platform_billing_settings LIMIT 1), false) THEN
    RETURN NULL;
  END IF;
  s := private.studio_stopped(v_tenant);
  SELECT * INTO d FROM studio_deletion_steps WHERE tenant_id = v_tenant;
  RETURN jsonb_build_object(
    'stopped_at', s.stopped_at, 'reason', s.reason, 'paid_before', s.paid_before,
    'closed_at', d.closed_at,
    'closing_email_at', d.sent -> 'email4' ->> 'at');
END;
$$;
REVOKE ALL ON FUNCTION public.my_studio_deletion() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_studio_deletion() TO authenticated;

-- Platform page: a held studio starts again (its emails go again, on their days).
CREATE OR REPLACE FUNCTION public.platform_retry_studio_deletion(p_tenant_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM private.platform_owner_only();
  DELETE FROM studio_deletion_steps WHERE tenant_id = p_tenant_id AND closed_at IS NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.platform_retry_studio_deletion(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.platform_retry_studio_deletion(UUID) TO authenticated;

-- Platform page: the platform owner checked in Takbull that a studio held for a payment paid
-- nothing. No payment is changed: one that is paid after all still counts (studio_stopped).
CREATE OR REPLACE FUNCTION public.platform_studio_nothing_paid(p_tenant_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  s RECORD;
BEGIN
  PERFORM private.platform_owner_only();
  s := private.studio_stopped(p_tenant_id);
  IF s.stopped_at IS NULL THEN RAISE EXCEPTION 'this studio is paying'; END IF;
  INSERT INTO studio_deletion_steps AS d (tenant_id, stopped_at, payment_checked_at) VALUES (p_tenant_id, s.stopped_at, now())
  ON CONFLICT (tenant_id) DO UPDATE SET payment_checked_at = now(), updated_at = now();
  INSERT INTO audit_log (tenant_id, actor_id, action, entity_type, entity_id)
  VALUES (p_tenant_id, auth.uid(), 'studio_deletion_nothing_paid', 'tenant', p_tenant_id);
END;
$$;
REVOKE ALL ON FUNCTION public.platform_studio_nothing_paid(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.platform_studio_nothing_paid(UUID) TO authenticated;

-- A deleted studio can't be charged or save a card. A charge is always recorded before it is made
-- (platform_payments, platform_card_checks, platform_setup_purchases, platform_setup_offers), so refusing the record refuses the charge. The row
-- lock waits for a deletion that is running, then sees it.
CREATE OR REPLACE FUNCTION private.refuse_deleted_studio()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_deleted TIMESTAMPTZ;
BEGIN
  SELECT deleted_at INTO v_deleted FROM tenants WHERE id = NEW.tenant_id FOR KEY SHARE;
  IF v_deleted IS NOT NULL THEN RAISE EXCEPTION 'studio_deleted' USING ERRCODE = 'P0001'; END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION private.refuse_deleted_studio() FROM PUBLIC, anon, authenticated;
CREATE OR REPLACE TRIGGER refuse_deleted_studio BEFORE INSERT ON platform_payments
  FOR EACH ROW EXECUTE FUNCTION private.refuse_deleted_studio();
CREATE OR REPLACE TRIGGER refuse_deleted_studio BEFORE INSERT ON platform_card_checks
  FOR EACH ROW EXECUTE FUNCTION private.refuse_deleted_studio();
CREATE OR REPLACE TRIGGER refuse_deleted_studio BEFORE INSERT ON platform_setup_purchases
  FOR EACH ROW EXECUTE FUNCTION private.refuse_deleted_studio();
CREATE OR REPLACE TRIGGER refuse_deleted_studio BEFORE UPDATE OF charge_status ON platform_setup_offers
  FOR EACH ROW WHEN (NEW.charge_status = 'pending') EXECUTE FUNCTION private.refuse_deleted_studio();
CREATE OR REPLACE TRIGGER refuse_deleted_studio BEFORE INSERT OR UPDATE OF card_token_enc ON studio_subscriptions
  FOR EACH ROW WHEN (NEW.card_token_enc IS NOT NULL) EXECUTE FUNCTION private.refuse_deleted_studio();

-- ---------------------------------------------------------------------------
-- 6. The delete guards let a studio's own deletion through (and nothing else)
--    Its expenses and accepted quotes go too: the studio is emailed them all first, and one copy
--    is kept 13 months. The question of its 7-year duty is A1 (7) in
--    docs/legal/AWAITING-LAWYER-REVIEW.md.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.protect_payments_append_only()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  v_jwt_role TEXT := coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb ->> 'role';
BEGIN
  -- A studio deleted for good (private.purge_studio) takes these rows with it.
  -- Never one that must be kept: that stops the whole deletion (studio_deletion_hold: 'must_keep').
  IF TG_OP = 'DELETE' AND public.studio_purge_running(OLD.tenant_id) THEN
    IF OLD.legal_hold OR OLD.retention_expires_at > now() THEN
      RAISE EXCEPTION 'payments are append-only: a payment that must be kept cannot be deleted'
        USING ERRCODE = 'insufficient_privilege';
    END IF;
    RETURN OLD;
  END IF;
  IF TG_OP = 'TRUNCATE' THEN
    RAISE EXCEPTION 'payments are append-only: TRUNCATE is not allowed'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  -- Anyone signed in (studio admin, client, platform owner), directly or through a
  -- definer function they called: never.
  IF current_user IN ('anon', 'authenticated') OR v_jwt_role IN ('anon', 'authenticated') THEN
    RAISE EXCEPTION 'payments are append-only: record a refund or adjustment as a new payment instead'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF TG_OP = 'DELETE' THEN
    IF OLD.external_document_id IS NULL
       AND OLD.invoice_issued_at IS NULL
       AND OLD.document_pdf_path IS NULL
       AND NOT OLD.legal_hold THEN
      RETURN OLD;  -- server takes back a payment no document was issued for
    END IF;
    RAISE EXCEPTION 'payments are append-only: a payment with a tax document or legal hold cannot be deleted'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  -- UPDATE by server code: the payment's life may move on; the money facts may not.
  IF NEW.id                  IS DISTINCT FROM OLD.id
  OR NEW.tenant_id           IS DISTINCT FROM OLD.tenant_id
  OR NEW.account_id          IS DISTINCT FROM OLD.account_id
  OR NEW.person_id           IS DISTINCT FROM OLD.person_id
  OR NEW.offering_id         IS DISTINCT FROM OLD.offering_id
  OR NEW.engagement_id       IS DISTINCT FROM OLD.engagement_id
  OR NEW.billing_account_id  IS DISTINCT FROM OLD.billing_account_id
  OR NEW.charge_type         IS DISTINCT FROM OLD.charge_type
  OR NEW.provider            IS DISTINCT FROM OLD.provider
  OR NEW.pretax_amount_minor IS DISTINCT FROM OLD.pretax_amount_minor
  OR NEW.vat_rate            IS DISTINCT FROM OLD.vat_rate
  OR NEW.vat_amount_minor    IS DISTINCT FROM OLD.vat_amount_minor
  OR NEW.total_amount_minor  IS DISTINCT FROM OLD.total_amount_minor
  OR NEW.currency            IS DISTINCT FROM OLD.currency
  OR NEW.refunds_payment_id  IS DISTINCT FROM OLD.refunds_payment_id
  OR NEW.created_by          IS DISTINCT FROM OLD.created_by
  OR NEW.created_at          IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'payments are append-only: who paid, what for and how much cannot change; record an adjustment instead'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.reject_expense_mutation()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
BEGIN
  -- A studio deleted for good (private.purge_studio) takes these rows with it.
  IF TG_OP = 'DELETE' AND public.studio_purge_running(OLD.tenant_id) THEN RETURN OLD; END IF;
  RAISE EXCEPTION 'expenses are immutable';
END;
$function$;

CREATE OR REPLACE FUNCTION public.prevent_waiver_evidence_update()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
BEGIN
  -- A studio deleted for good (private.purge_studio) takes these rows with it.
  IF TG_OP = 'DELETE' AND public.studio_purge_running(OLD.tenant_id) THEN RETURN OLD; END IF;
  RAISE EXCEPTION 'waiver_evidence rows are immutable';
END;
$function$;

CREATE OR REPLACE FUNCTION public.trg_quotes_before_delete()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
BEGIN
  -- A studio deleted for good (private.purge_studio) takes these rows with it.
  IF TG_OP = 'DELETE' AND public.studio_purge_running(OLD.tenant_id) THEN RETURN OLD; END IF;
  IF OLD.status = 'accepted' THEN
    RAISE EXCEPTION 'an accepted quote cannot be deleted' USING ERRCODE = 'check_violation';
  END IF;
  RETURN OLD;
END;
$function$;

CREATE OR REPLACE FUNCTION public.trg_quote_lines_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  v_status TEXT;
  v_quote  UUID := COALESCE(NEW.quote_id, OLD.quote_id);
BEGIN
  -- A studio deleted for good (private.purge_studio) takes these rows with it.
  IF TG_OP = 'DELETE' AND public.studio_purge_running(OLD.tenant_id) THEN RETURN OLD; END IF;
  SELECT status INTO v_status FROM quotes WHERE id = v_quote;
  -- v_status IS NULL: parent being deleted (cascade) — allow.
  IF v_status IS NOT NULL AND v_status NOT IN ('draft', 'sent') THEN
    RAISE EXCEPTION 'quote % is %, its lines are locked', v_quote, v_status
      USING ERRCODE = 'check_violation';
  END IF;
  IF TG_OP <> 'DELETE' THEN
    IF NEW.tenant_id IS DISTINCT FROM (SELECT tenant_id FROM quotes WHERE id = NEW.quote_id) THEN
      RAISE EXCEPTION 'quote line tenant mismatch' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;
  RETURN OLD;
END;
$function$;

-- The security log stays when a studio is deleted. Its "who" points at a login, which the
-- database empties when that login is deleted (ON DELETE SET NULL); that one change is let
-- through during this studio's purge only. Everything else about the log is as before.
CREATE OR REPLACE FUNCTION protect_audit_log()
RETURNS TRIGGER LANGUAGE plpgsql
SET search_path = public AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.actor_id IS NULL AND OLD.actor_id IS NOT NULL
       AND (to_jsonb(NEW) - 'actor_id') = (to_jsonb(OLD) - 'actor_id')
       AND public.studio_purge_running(OLD.tenant_id) THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'audit_log rows cannot be changed';
  END IF;
  -- DELETE
  IF OLD.created_at > now() - interval '24 months'
     AND coalesce(current_setting('app.allow_audit_purge', true), '') <> 'on' THEN
    RAISE EXCEPTION 'audit_log rows are kept for 24 months (set app.allow_audit_purge for a deliberate studio purge)';
  END IF;
  RETURN OLD;
END;
$$;

-- Uploaded files of deleted studios that are still there (a failed removal is tried again daily).
CREATE OR REPLACE FUNCTION public.studio_deletion_files_left()
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object('tenant_id', d.tenant_id, 'domains', to_jsonb(d.custom_domain_ids), 'files',
           (SELECT coalesce(jsonb_agg(jsonb_build_array(o.bucket_id, o.name)), '[]'::jsonb)
              FROM private.studio_storage_objects(d.tenant_id) o))), '[]'::jsonb)
    FROM studio_deletions d
   WHERE d.files_deleted_at IS NULL;
$$;
REVOKE ALL ON FUNCTION public.studio_deletion_files_left() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.studio_deletion_files_left() TO service_role;
