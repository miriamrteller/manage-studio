-- No place waits for its form more than 12 hours past its deadline. send-waiver-reminder runs
-- every 6 hours and either keeps a paid place (form still owed, shown) or ends an unpaid one.
-- A place stuck here means the job is not running or skips it, and a family is left in limbo
-- (prevention for #762 / #767).
SELECT count(*)
FROM engagements e
WHERE e.status = 'pending_waiver'
  AND e.waiver_deadline IS NOT NULL
  AND e.waiver_deadline < now() - interval '12 hours';
