-- =============================================================================
-- run-class-reminders: every 30 minutes through the morning, not once.
--
-- Owner, 2 Dec 2026: the free trial morning email (class_reminders.trial, see
-- supabase/functions/_shared/trial-send.ts) should reach everyone who booked,
-- including people who book after the first run. Every email is claimed once in
-- notification_log (unique indexes), so later runs only reach people who
-- enrolled or booked since; nobody gets the same email twice.
--
-- 04:10-12:40 UTC = 06:10-14:40 Israel in winter (07:10-15:40 summer), before
-- the earliest afternoon class. ADDITIVE (schedule only).
-- =============================================================================

SELECT cron.unschedule(jobid)
FROM cron.job
WHERE command ILIKE '%/functions/v1/run-class-reminders%';

SELECT cron.schedule(
  '10,40 4-12 * * *',
  $$
  SELECT net.http_post(
    url := get_supabase_functions_url() || '/functions/v1/run-class-reminders',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', get_cron_secret()
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 120000
  );
  $$
);
