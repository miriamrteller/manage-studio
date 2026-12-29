-- =============================================================================
-- A cancelled plan ends (29 Dec 2026).
--
-- The terms say a studio that cancels keeps access until the end of the period it paid for. Until
-- now a saved card counted as a plan for ever (studio_taking_new_bookings, and the app's lock page),
-- so a studio whose cancelled plan had run out stayed open for free. The card stays saved after a
-- plan ends, so "has a plan" now asks whether the plan is still running.
--
-- * private.studio_plan_ended_on(studio): the last day of a cancelled plan, once it is over. The
--   same rule as planEndedOn in packages/shared/src/platformPlan.ts.
-- * studio_taking_new_bookings: after a plan ended, client pages take bookings for 5 more days
--   (TRIAL_GRACE_DAYS, as after a trial), then no new ones. Never before the studio's own free
--   time (its trial end date) is over.
-- * "Keep my plan" works until the plan ends. After that the studio chooses a plan again, so it is
--   never charged for the time it was closed.
-- Nothing is deleted, and links to pay money already owed keep working. No data is changed.
-- =============================================================================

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
      SELECT GREATEST(s.next_charge_on, s.free_until, CASE WHEN s.founder THEN DATE '2026-12-31' END) AS last_day
    ) e
   WHERE s.tenant_id = p_tenant_id
     AND s.cancel_at_period_end
     AND s.next_charge_on IS NOT NULL
     AND e.last_day < (now() AT TIME ZONE 'Asia/Jerusalem')::date;
$$;
COMMENT ON FUNCTION private.studio_plan_ended_on(UUID) IS
  'The last day of a studio''s cancelled OpalSwift plan, once that day is over; NULL while a plan runs or was never cancelled.';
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
           p.last_day + 5 < (now() AT TIME ZONE 'Asia/Jerusalem')::date
           AND (t.trial_ends_at IS NULL OR t.trial_ends_at <= now())
           AND (t.bookings_close_at IS NULL OR t.bookings_close_at <= now())
         ELSE
           t.bookings_close_at IS NOT NULL
           AND t.bookings_close_at <= now()
           AND NOT EXISTS (
             SELECT 1 FROM studio_subscriptions s
              WHERE s.tenant_id = t.id AND s.card_token_enc IS NOT NULL
           )
       END
  );
$$;
COMMENT ON FUNCTION public.studio_taking_new_bookings(UUID) IS
  'False once a studio''s free trial, or its cancelled OpalSwift plan, and the 5 booking days after it have passed with no plan.';
REVOKE ALL ON FUNCTION public.studio_taking_new_bookings(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.studio_taking_new_bookings(UUID) TO anon, authenticated, service_role;

-- "Cancel plan" / "Keep my plan", as before, except that a plan that has ended can't be kept.
CREATE OR REPLACE FUNCTION set_my_plan_cancelled(p_cancel BOOLEAN)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tenant UUID := get_my_tenant_id();
BEGIN
  IF v_tenant IS NULL OR NOT EXISTS (
    SELECT 1 FROM user_profiles
    WHERE id = auth.uid() AND tenant_id = v_tenant AND 'tenant_admin' = ANY(role)
  ) THEN
    RAISE EXCEPTION 'tenant_admin role required' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF NOT coalesce(p_cancel, false) AND private.studio_plan_ended_on(v_tenant) IS NOT NULL THEN
    RAISE EXCEPTION 'plan_ended' USING ERRCODE = 'P0001';
  END IF;
  UPDATE studio_subscriptions
     SET cancel_at_period_end = coalesce(p_cancel, false), updated_at = now()
   WHERE tenant_id = v_tenant;
END;
$$;
REVOKE ALL ON FUNCTION set_my_plan_cancelled(BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION set_my_plan_cancelled(BOOLEAN) TO authenticated;
