-- Bug 24 Dec 2026 (workflow audit): Owed to you showed a failed monthly payment "since" its
-- last attempt, which moved on each retry. billing_schedules.first_failed_at is set once.
CREATE TEMP TABLE ids AS SELECT
  gen_random_uuid() AS studio, gen_random_uuid() AS person, gen_random_uuid() AS offering,
  gen_random_uuid() AS eng, gen_random_uuid() AS billing, gen_random_uuid() AS schedule;

INSERT INTO tenants (id, name, subdomain, contact_email, payment_provider, invoicing_provider)
SELECT studio, 'Studio', 'mff-' || substr(md5(random()::text), 1, 8), 's@example.test', 'grow', 'grow' FROM ids;
INSERT INTO people (id, tenant_id, name) SELECT person, studio, 'Pupil' FROM ids;
INSERT INTO offerings (id, tenant_id, name, offering_type, duration_mins)
SELECT offering, studio, 'Ballet', 'appointment', 60 FROM ids;
INSERT INTO billing_accounts (id, tenant_id, person_id) SELECT billing, studio, person FROM ids;
INSERT INTO engagements (id, tenant_id, person_id, offering_id, status, billing_account_id)
SELECT eng, studio, person, offering, 'active', billing FROM ids;
INSERT INTO billing_schedules (id, tenant_id, engagement_id, billing_account_id, next_billing_date, status)
SELECT schedule, studio, eng, billing, '2026-12-01', 'active' FROM ids;

DO $$
DECLARE
  v ids%ROWTYPE;
  f timestamptz;
BEGIN
  SELECT * INTO v FROM ids;
  IF (SELECT first_failed_at FROM billing_schedules WHERE id = v.schedule) IS NOT NULL THEN
    RAISE EXCEPTION 'FAIL a new plan has a first failed date';
  END IF;

  -- 1. First failed attempt (what apply-billing-schedule-dunning-failure writes).
  UPDATE billing_schedules SET attempt_count = 1, last_attempt_at = '2026-12-01 05:00+00', last_error = 'declined'
   WHERE id = v.schedule;
  SELECT first_failed_at INTO f FROM billing_schedules WHERE id = v.schedule;
  IF f IS DISTINCT FROM '2026-12-01 05:00+00'::timestamptz THEN
    RAISE EXCEPTION 'FAIL first failure not kept: %', f;
  END IF;

  -- 2. Retries, then suspension after the third: the date never moves, and code cannot move it.
  UPDATE billing_schedules SET attempt_count = 2, last_attempt_at = '2026-12-04 05:00+00' WHERE id = v.schedule;
  UPDATE billing_schedules SET attempt_count = 3, last_attempt_at = '2026-12-08 05:00+00', status = 'suspended'
   WHERE id = v.schedule;
  UPDATE billing_schedules SET first_failed_at = '2026-12-20 05:00+00' WHERE id = v.schedule;
  SELECT first_failed_at INTO f FROM billing_schedules WHERE id = v.schedule;
  IF f IS DISTINCT FROM '2026-12-01 05:00+00'::timestamptz THEN
    RAISE EXCEPTION 'FAIL first failure moved on retry: %', f;
  END IF;

  -- 3. Paid (what advance-billing-schedule writes): cleared.
  UPDATE billing_schedules SET attempt_count = 0, last_error = NULL, last_attempt_at = '2026-12-10 09:00+00', status = 'active'
   WHERE id = v.schedule;
  IF (SELECT first_failed_at FROM billing_schedules WHERE id = v.schedule) IS NOT NULL THEN
    RAISE EXCEPTION 'FAIL first failed date not cleared when paid';
  END IF;

  -- 4. A later failure starts its own date.
  UPDATE billing_schedules SET attempt_count = 1, last_attempt_at = '2027-01-01 05:00+00' WHERE id = v.schedule;
  IF (SELECT first_failed_at FROM billing_schedules WHERE id = v.schedule) IS DISTINCT FROM '2027-01-01 05:00+00'::timestamptz THEN
    RAISE EXCEPTION 'FAIL next failure did not start its own date';
  END IF;

  -- 5. The invariant holds.
  IF (SELECT count(*) FROM billing_schedules
       WHERE (attempt_count = 0 AND first_failed_at IS NOT NULL)
          OR (attempt_count > 0 AND first_failed_at > last_attempt_at)) <> 0 THEN
    RAISE EXCEPTION 'FAIL invariant 005';
  END IF;
  RAISE NOTICE 'monthly first failed: all checks passed';
END;
$$;
SELECT 'monthly first failed: all checks passed' AS result;
