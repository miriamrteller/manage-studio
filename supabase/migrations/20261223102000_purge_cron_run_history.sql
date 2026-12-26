-- Keep only 14 days of pg_cron run history.
--
-- pg_cron writes one row to cron.job_run_details for every run of every job and
-- never deletes them. On prod that log was 122 MB of the 148 MB database on
-- 23 Dec 2026 (about 237,000 rows since August, about 1,900 more a day). The
-- Free plan's 500 MB database quota counts it.
--
-- Nothing reads rows older than a few days: the runbooks look at the latest 20,
-- and db-health, the invariants and the control page don't read this table.
--
-- Deletes in small batches: at most 10,000 of the oldest rows an hour, oldest
-- first by runid (the primary key), so each run is short and never slows live.
-- The backlog clears in about a day; after that each run deletes about 80 rows.
-- Deleted space is reused by new rows, so the table stops growing. The database
-- size Supabase measures does not drop by itself (that needs VACUUM FULL).

SELECT cron.unschedule(jobid) FROM cron.job WHERE jobname = 'purge-cron-run-history';

SELECT cron.schedule(
  'purge-cron-run-history',
  '17 * * * *',
  $$
  DELETE FROM cron.job_run_details
  WHERE runid IN (
    SELECT runid FROM cron.job_run_details
    WHERE coalesce(end_time, start_time) < now() - INTERVAL '14 days'
    ORDER BY runid
    LIMIT 10000
  );
  $$
);
