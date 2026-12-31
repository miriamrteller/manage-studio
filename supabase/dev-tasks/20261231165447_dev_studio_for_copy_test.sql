-- DEV ONLY (run by the dev-task workflow on the dev project, never on prod).
--
-- One made-up studio, already closed after a trial, so studio-files.yml makes a real encrypted
-- closing copy of it. That copy is opened by hand with the backup key before any studio can be
-- emailed, closed or deleted: docs/deployment/BACKUP-RESTORE-RUNBOOK.md, "Studio copies".
--
-- It has no logins, so no email ever goes and it can never be deleted by itself. Nobody's details
-- are in it.
DO $$
DECLARE
  v_id UUID;
BEGIN
  INSERT INTO tenants (name, subdomain, contact_email, skin, business_preset, signup_source, trial_ends_at, created_at)
  VALUES ('Copy Test Studio', 'copy-test', 'copy-test@example.com', 'generic', 'services', 'self_serve',
          date_trunc('milliseconds', now()) - interval '91 days', now())
  RETURNING id INTO v_id;
  INSERT INTO people (tenant_id, name) VALUES (v_id, 'Made-up client one'), (v_id, 'Made-up client two');
  INSERT INTO studio_deletion_steps (tenant_id, stopped_at, closed_at, sent)
  SELECT v_id, t.trial_ends_at, now(), jsonb_build_object('files_wanted',
           jsonb_build_object('kind', 'closing', 'at', now(), 'link_ends_at', now() + interval '30 days'))
    FROM tenants t WHERE t.id = v_id;
  IF NOT EXISTS (SELECT 1 FROM private.studio_files_wanted() w WHERE w.tenant_id = v_id AND w.kind = 'closing') THEN
    RAISE EXCEPTION 'dev_studio_for_copy_test: its copy is not asked for';
  END IF;
  RAISE NOTICE 'dev_studio_for_copy_test: 1 studio, its closing copy is asked for';
END $$;
