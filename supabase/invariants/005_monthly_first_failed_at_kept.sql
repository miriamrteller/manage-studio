-- A failed monthly payment keeps the date it first failed (bug 24 Dec 2026, migration
-- 20261224170733): a schedule that is not failing has no first_failed_at, and a failing one
-- never has a first failure later than its last attempt.
SELECT count(*)
  FROM billing_schedules
 WHERE (attempt_count = 0 AND first_failed_at IS NOT NULL)
    OR (attempt_count > 0 AND first_failed_at IS NOT NULL AND last_attempt_at IS NOT NULL
        AND first_failed_at > last_attempt_at);
