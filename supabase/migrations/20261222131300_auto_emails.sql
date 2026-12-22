-- =============================================================================
-- The studio's own automatic emails (owner, 22 Dec 2026).
--
-- A studio writes an email once and picks when it goes: N days before or after
-- something OpalSwift already knows (an enrolment, the first class, a trial
-- class, a pupil's birthday, the last class or booking, an appointment or
-- project), or on the day. run-auto-emails sends it every morning to whoever it
-- is due for, once each (notification_log dunning_key, template 'auto_email').
-- Rules and words: packages/shared/src/autoEmails.ts.
--
-- The studio's admins read and write their own rows; the job reads with the
-- service role. ADDITIVE (new table and a cron schedule).
-- =============================================================================

CREATE TABLE IF NOT EXISTS auto_emails (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name TEXT NOT NULL DEFAULT '' CHECK (char_length(name) <= 80),
  event TEXT NOT NULL
    CHECK (event IN ('enrolled', 'first_class', 'trial_class', 'birthday', 'last_visit', 'booking')),
  direction TEXT NOT NULL CHECK (direction IN ('before', 'after', 'on')),
  days INT NOT NULL DEFAULT 0 CHECK (days BETWEEN 0 AND 365),
  -- One class, service or package; NULL = all. An email for a deleted class goes with it.
  offering_id UUID REFERENCES offerings(id) ON DELETE CASCADE,
  kind TEXT NOT NULL DEFAULT 'service' CHECK (kind IN ('service', 'marketing')),
  -- { subject: {en, he}, message: {en, he}, signoff: {en, he} }
  words JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(words) = 'object' AND pg_column_size(words) < 20000),
  enabled BOOLEAN NOT NULL DEFAULT true,
  -- When it was last switched on (or added): it never sends for a day before that,
  -- so a new email never catches up on past days. Set by the app on every switch-on.
  enabled_since TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (direction <> 'on' OR days = 0)
);

COMMENT ON TABLE auto_emails IS
  'The studio''s own automatic emails (owner, 22 Dec 2026): when they go and their words. Sent by run-auto-emails. packages/shared/src/autoEmails.ts.';

CREATE INDEX IF NOT EXISTS idx_auto_emails_tenant ON auto_emails(tenant_id) WHERE enabled;
CREATE INDEX IF NOT EXISTS idx_auto_emails_offering ON auto_emails(offering_id) WHERE offering_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_auto_emails_created_by ON auto_emails(created_by) WHERE created_by IS NOT NULL;

-- At most 30 per studio (AUTO_EMAIL_MAX_PER_STUDIO).
CREATE OR REPLACE FUNCTION auto_emails_limit()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF (SELECT count(*) FROM auto_emails WHERE tenant_id = NEW.tenant_id) >= 30 THEN
    RAISE EXCEPTION 'auto_emails_limit' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS auto_emails_limit ON auto_emails;
CREATE TRIGGER auto_emails_limit BEFORE INSERT ON auto_emails
  FOR EACH ROW EXECUTE FUNCTION auto_emails_limit();

ALTER TABLE auto_emails ENABLE ROW LEVEL SECURITY;

CREATE POLICY auto_emails_super_admin ON auto_emails FOR ALL USING (is_super_admin());
CREATE POLICY auto_emails_admin ON auto_emails FOR ALL
  USING (tenant_id = get_my_tenant_id() AND EXISTS (
    SELECT 1 FROM user_profiles WHERE id = (SELECT auth.uid()) AND 'tenant_admin' = ANY(role)))
  WITH CHECK (tenant_id = get_my_tenant_id() AND EXISTS (
    SELECT 1 FROM user_profiles WHERE id = (SELECT auth.uid()) AND 'tenant_admin' = ANY(role)));

REVOKE ALL ON TABLE auto_emails FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE auto_emails TO authenticated;
GRANT ALL ON TABLE auto_emails TO service_role;

-- Every morning, with the class emails: 06:20 and a catch-up at 09:20 UTC
-- (08:20 / 11:20 Israel in winter). Each email is claimed once, so the second
-- run only sends what the first could not.
SELECT cron.unschedule(jobid)
FROM cron.job
WHERE command ILIKE '%/functions/v1/run-auto-emails%';

SELECT cron.schedule(
  '20 6,9 * * *',
  $$
  SELECT net.http_post(
    url := get_supabase_functions_url() || '/functions/v1/run-auto-emails',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', get_cron_secret()
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 120000
  );
  $$
);
