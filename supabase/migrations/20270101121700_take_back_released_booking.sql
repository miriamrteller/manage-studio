-- =============================================================================
-- A late payment takes its booking back under the studio's lock (found on 1 Jan 2027).
--
-- When a package lets an unpaid booking go and the client's payment arrives just after,
-- finalise-payment brings the booking back if its time is still free. It looked for clashes and
-- then saved in separate calls, without the lock create_scheduling_hold and move_booking take. So a
-- new hold or a move for the same time, at the same moment, could both win: two people, one time.
--
-- take_back_released_booking checks and saves in one transaction, under
-- pg_advisory_xact_lock(hashtext(tenant)):
--   * the booking must still be the one that was let go for not paying;
--   * its time must still be ahead, and free of other bookings and live holds.
-- Then it is pending payment again (the payment goes on to finish it). It returns 'ok', 'taken',
-- 'past' or 'not_released'. For Edge Functions only.
--
-- Also: one hold makes one booking. Two presses of "Continue" at the same moment could each make
-- a booking for the same hold (checked on prod 1 Jan 2027: none so far).
-- =============================================================================

SET lock_timeout = '10s';

CREATE OR REPLACE FUNCTION public.take_back_released_booking(
  p_tenant_id     UUID,
  p_engagement_id UUID
)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_eng engagements%ROWTYPE;
BEGIN
  IF p_tenant_id IS NULL OR p_engagement_id IS NULL THEN
    RAISE EXCEPTION 'invalid booking';
  END IF;

  -- Holds, moves and this take turns for one studio (the same lock as create_scheduling_hold).
  PERFORM pg_advisory_xact_lock(hashtext(p_tenant_id::text));

  SELECT * INTO v_eng FROM engagements
  WHERE id = p_engagement_id AND tenant_id = p_tenant_id
  FOR UPDATE;
  IF NOT FOUND OR v_eng.status <> 'cancelled' OR v_eng.cancellation_reason IS DISTINCT FROM 'unpaid_released'
     OR v_eng.booked_starts_at IS NULL OR v_eng.booked_ends_at IS NULL THEN
    RETURN 'not_released';
  END IF;

  IF v_eng.booked_starts_at <= now() THEN
    RETURN 'past';
  END IF;

  IF EXISTS (
    SELECT 1 FROM engagements e
    WHERE e.tenant_id = p_tenant_id
      AND e.id <> p_engagement_id
      AND e.booked_starts_at IS NOT NULL
      AND e.status IN ('active', 'pending_payment', 'pending_waiver')
      AND e.booked_starts_at < v_eng.booked_ends_at AND e.booked_ends_at > v_eng.booked_starts_at
  ) OR EXISTS (
    SELECT 1 FROM scheduling_holds h
    WHERE h.tenant_id = p_tenant_id
      AND h.released_at IS NULL AND h.expires_at > now()
      AND h.engagement_id IS DISTINCT FROM p_engagement_id
      AND h.starts_at < v_eng.booked_ends_at AND h.ends_at > v_eng.booked_starts_at
  ) THEN
    RETURN 'taken';
  END IF;

  UPDATE engagements
  SET status = 'pending_payment', cancelled_at = NULL, cancellation_reason = NULL, updated_at = now()
  WHERE id = p_engagement_id AND tenant_id = p_tenant_id;
  RETURN 'ok';
END;
$$;

COMMENT ON FUNCTION public.take_back_released_booking(UUID, UUID) IS
  'Brings back a booking let go for not paying, under the studio''s lock, when its time is still ahead and free. ok / taken / past / not_released. Edge Functions only.';

REVOKE ALL ON FUNCTION public.take_back_released_booking(UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.take_back_released_booking(UUID, UUID) TO service_role;

-- One hold makes one booking. Checked on prod 1 Jan 2027: no hold has two. Where a database
-- already has one with two, nothing is changed (a release never changes data): the rule is left
-- off with a warning, and db-health's invariants show it.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.engagements
    WHERE scheduling_hold_id IS NOT NULL
    GROUP BY scheduling_hold_id HAVING count(*) > 1
  ) THEN
    RAISE WARNING 'engagements_one_per_hold not made: a hold already has two bookings';
  ELSE
    CREATE UNIQUE INDEX IF NOT EXISTS engagements_one_per_hold
      ON public.engagements (scheduling_hold_id) WHERE scheduling_hold_id IS NOT NULL;
  END IF;
END $$;
