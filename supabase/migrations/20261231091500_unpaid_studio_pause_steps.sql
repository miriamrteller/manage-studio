-- =============================================================================
-- One gentle pause for every studio that stops paying (owner, 31 Dec 2026).
--
-- "yes, lets have the same rule for all non paying clients", "first freeze certain admin
-- actions, then all admin then their clients access", and she chose 7, 14 and 28 days. The steps
-- are PAUSE_STEP_DAYS in packages/shared/src/platformPlan.ts; client bookings are the database's
-- part (the admin steps are the app's).
--
-- * private.studio_plan_ended_on(studio) now also ends a plan whose card was declined on every
--   try (the due day, 3 and 7 days later, PLAN_RETRY_DAYS): its last day is the last try. Until
--   now such a studio kept everything for ever, with a banner only (10 Nov 2026). Free time
--   OpalSwift gave the studio still comes first. Updating the card sets failed_attempts back to 0,
--   so the plan runs again at once, and the next daily run charges it.
-- * studio_taking_new_bookings: client pages take bookings for 28 days after a plan stops (was 5).
-- * After a free trial, bookings also stay open 28 days (bookingsCloseAfterTrial, which new
--   studios store in tenants.bookings_close_at). Studios that signed up before stored 5 days; the
--   rule reads the later of the two, so no saved value changes. Studios OpalSwift set up have no
--   booking day and are untouched.
-- * tenants.pause_emails_sent: which pause emails a studio was sent, so each goes once.
-- Nothing is deleted, and links to pay money already owed keep working.
-- To undo: put both functions back as in 20261229203700_cancelled_plan_ends.sql; the column can stay.
-- =============================================================================
SET lock_timeout = '10s';

ALTER TABLE tenants ADD COLUMN IF NOT EXISTS pause_emails_sent TEXT[] NOT NULL DEFAULT '{}';
COMMENT ON COLUMN tenants.pause_emails_sent IS
  'Pause emails sent to a studio that stopped paying, as "<day it stopped>:<email>", so each goes once (platform-pause-emails.ts).';
-- tenants has column-level SELECT grants: every new column must be readable by
-- authenticated (supabase/tests/security/run.sh). The list holds no personal data.
GRANT SELECT (pause_emails_sent) ON TABLE public.tenants TO authenticated;

CREATE OR REPLACE FUNCTION private.studio_plan_ended_on(p_tenant_id UUID)
RETURNS DATE
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT e.last_day
    FROM studio_subscriptions s
    CROSS JOIN LATERAL (
      -- GREATEST skips empty values. Founders are free to the end of 2026.
      SELECT GREATEST(
        CASE WHEN s.cancel_at_period_end THEN s.next_charge_on ELSE s.next_charge_on + 7 END,
        s.free_until,
        CASE WHEN s.founder THEN DATE '2026-12-31' END
      ) AS last_day
    ) e
   WHERE s.tenant_id = p_tenant_id
     AND s.next_charge_on IS NOT NULL
     AND (s.cancel_at_period_end OR coalesce(s.failed_attempts, 0) >= 3)
     AND e.last_day < (now() AT TIME ZONE 'Asia/Jerusalem')::date;
$$;
COMMENT ON FUNCTION private.studio_plan_ended_on(UUID) IS
  'The last day of a studio''s OpalSwift plan that stopped (cancelled, or declined on every try), once that day is over; NULL while a plan runs.';
REVOKE ALL ON FUNCTION private.studio_plan_ended_on(UUID) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.studio_taking_new_bookings(p_tenant_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT NOT EXISTS (
    SELECT 1
      FROM tenants t
      CROSS JOIN LATERAL (SELECT private.studio_plan_ended_on(t.id) AS last_day) p
     WHERE t.id = p_tenant_id
       AND CASE
         WHEN p.last_day IS NOT NULL THEN
           p.last_day + 28 < (now() AT TIME ZONE 'Asia/Jerusalem')::date
           AND (t.trial_ends_at IS NULL OR t.trial_ends_at <= now())
           AND (t.bookings_close_at IS NULL OR GREATEST(t.bookings_close_at, t.trial_ends_at + interval '28 days') <= now())
         ELSE
           t.bookings_close_at IS NOT NULL
           AND GREATEST(t.bookings_close_at, t.trial_ends_at + interval '28 days') <= now()
           AND NOT EXISTS (
             SELECT 1 FROM studio_subscriptions s
              WHERE s.tenant_id = t.id AND s.card_token_enc IS NOT NULL
           )
       END
  );
$$;
COMMENT ON FUNCTION public.studio_taking_new_bookings(UUID) IS
  'False once a studio''s free trial, or its OpalSwift plan, stopped more than 28 days ago with no plan running.';
REVOKE ALL ON FUNCTION public.studio_taking_new_bookings(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.studio_taking_new_bookings(UUID) TO anon, authenticated, service_role;
