-- When a monthly payment first failed (bug 24 Dec 2026, workflow audit).
--
-- Owed to you showed a failed monthly payment "since" its LAST attempt, which moves on each
-- retry, and listed it only when engagements.billing_status was 'past_due', which nothing ever
-- set. The failing state lives on the billing schedule (attempt_count > 0 after a failed charge,
-- back to 0 when the month is paid). This keeps one more fact there, set by the database itself
-- so every path that records a failure or a payment keeps it right:
--   first_failed_at: set once, on the first failed attempt; unchanged through retries
--   (and through suspension after the third); cleared when the payment goes through.
-- It does not change when or whether anyone is charged or reminded.

ALTER TABLE billing_schedules ADD COLUMN IF NOT EXISTS first_failed_at TIMESTAMPTZ;

COMMENT ON COLUMN billing_schedules.first_failed_at IS
  'When the monthly payment now failing first failed. Set once by trigger on the first failed attempt, kept through retries, cleared when attempt_count goes back to 0.';

CREATE OR REPLACE FUNCTION billing_schedules_first_failed_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.attempt_count = 0 THEN
    NEW.first_failed_at := NULL;
  ELSIF TG_OP = 'UPDATE' AND OLD.attempt_count > 0 THEN
    -- Still the same failing payment: the date never moves.
    NEW.first_failed_at := OLD.first_failed_at;
  ELSE
    -- The first failed attempt (0 -> 1).
    NEW.first_failed_at := COALESCE(NEW.last_attempt_at, now());
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_billing_schedules_first_failed_at ON billing_schedules;
CREATE TRIGGER trg_billing_schedules_first_failed_at
  BEFORE INSERT OR UPDATE OF attempt_count, last_attempt_at, first_failed_at ON billing_schedules
  FOR EACH ROW EXECUTE FUNCTION billing_schedules_first_failed_at();

-- Failures that already exist: only a date the records prove. After exactly one failed attempt
-- the last attempt IS the first failure. After more than one, the first date was overwritten
-- and is not stored anywhere, so it stays empty (Owed to you then shows no "since" date).
ALTER TABLE billing_schedules DISABLE TRIGGER trg_billing_schedules_first_failed_at;
UPDATE billing_schedules
   SET first_failed_at = last_attempt_at
 WHERE attempt_count = 1
   AND last_attempt_at IS NOT NULL
   AND first_failed_at IS NULL;
ALTER TABLE billing_schedules ENABLE TRIGGER trg_billing_schedules_first_failed_at;
