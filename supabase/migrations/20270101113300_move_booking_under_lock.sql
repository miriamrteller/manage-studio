-- =============================================================================
-- Moving a booking checks and saves under the studio's lock (bug found on 1 Jan 2027).
--
-- change-booking checked the free times, then looked for clashes, then saved, in three separate
-- calls and without the lock create_scheduling_hold takes. So two moves, or a move and a new hold
-- at the same moment, could both take the same time. Its clash check also left out the times next
-- to a booking when the studio keeps them free.
--
-- move_booking does all of it in one transaction, under pg_advisory_xact_lock(hashtext(tenant)),
-- the same lock create_scheduling_hold takes, so moves and holds for a studio take turns:
--   * the booking must still be changeable and still at the time the caller saw;
--   * a client may only pick a time the booking page offers (get_available_slots_moving);
--   * nobody (studio or client) may move onto another booking or a live hold;
--   * a client may not move onto the time next to one when the studio keeps those times free. The
--     studio itself still can, as before (a place an action can be done now is never taken away).
-- It returns 'ok', 'taken' or 'not_changeable'. For Edge Functions only: change-booking checks
-- who may change the booking first.
--
-- DEPENDENCIES: 20270101113100_move_booking_next_to_itself.sql (after 20270101113200_founder_places_left.sql)
-- =============================================================================

SET lock_timeout = '10s';

CREATE OR REPLACE FUNCTION public.move_booking(
  p_tenant_id     UUID,
  p_engagement_id UUID,
  p_old_start     TIMESTAMPTZ,
  p_new_start     TIMESTAMPTZ,
  p_new_end       TIMESTAMPTZ,
  p_offered_only  BOOLEAN
)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_eng       engagements%ROWTYPE;
  v_subdomain TEXT;
  v_keep_free BOOLEAN;
  v_buffer    INT;
  v_pad       INTERVAL;
BEGIN
  IF p_tenant_id IS NULL OR p_engagement_id IS NULL OR p_new_start IS NULL OR p_new_end IS NULL
     OR p_new_end <= p_new_start THEN
    RAISE EXCEPTION 'invalid move';
  END IF;

  -- Moves and holds for one studio take turns (the same lock as create_scheduling_hold).
  PERFORM pg_advisory_xact_lock(hashtext(p_tenant_id::text));

  SELECT * INTO v_eng FROM engagements
  WHERE id = p_engagement_id AND tenant_id = p_tenant_id
  FOR UPDATE;
  IF NOT FOUND
     OR v_eng.status NOT IN ('active', 'pending_payment', 'pending_waiver')
     OR v_eng.booked_starts_at IS DISTINCT FROM p_old_start THEN
    RETURN 'not_changeable';
  END IF;

  IF p_offered_only THEN
    SELECT t.subdomain INTO v_subdomain FROM tenants t WHERE t.id = p_tenant_id;
    IF NOT EXISTS (
      SELECT 1 FROM get_available_slots_moving(
        v_subdomain, v_eng.offering_id, (p_new_start AT TIME ZONE 'Asia/Jerusalem')::date, p_engagement_id
      ) s
      WHERE s.starts_at = p_new_start
    ) THEN
      RETURN 'taken';
    END IF;
  END IF;

  -- For a client, the times next to every other booking and hold, when the studio keeps them free:
  -- one more appointment of this length plus the studio's gap, as the booking page works it out.
  -- The studio's own moves may still sit right next to another booking.
  SELECT s.keep_next_free, s.buffer_mins INTO v_keep_free, v_buffer
  FROM tenant_scheduling_settings s WHERE s.tenant_id = p_tenant_id;
  v_pad := CASE WHEN p_offered_only AND COALESCE(v_keep_free, false)
    THEN (p_new_end - p_new_start) + make_interval(mins => COALESCE(v_buffer, 0))
    ELSE interval '0' END;

  IF EXISTS (
    SELECT 1 FROM engagements e
    WHERE e.tenant_id = p_tenant_id
      AND e.id <> p_engagement_id
      AND e.booked_starts_at IS NOT NULL
      AND e.status IN ('active', 'pending_payment', 'pending_waiver')
      AND e.booked_starts_at < p_new_end + v_pad AND e.booked_ends_at > p_new_start - v_pad
  ) OR EXISTS (
    SELECT 1 FROM scheduling_holds h
    WHERE h.tenant_id = p_tenant_id
      AND h.released_at IS NULL AND h.expires_at > now()
      AND h.engagement_id IS DISTINCT FROM p_engagement_id
      AND h.starts_at < p_new_end + v_pad AND h.ends_at > p_new_start - v_pad
  ) THEN
    RETURN 'taken';
  END IF;

  UPDATE engagements
  SET booked_starts_at = p_new_start, booked_ends_at = p_new_end, updated_at = now()
  WHERE id = p_engagement_id AND tenant_id = p_tenant_id;
  RETURN 'ok';
END;
$$;

COMMENT ON FUNCTION public.move_booking(UUID, UUID, TIMESTAMPTZ, TIMESTAMPTZ, TIMESTAMPTZ, BOOLEAN) IS
  'Moves a booking under the studio''s lock: still changeable, free of other bookings and holds, and for a client a time the booking page offers (so not next to another booking when those times are kept free). ok / taken / not_changeable. Edge Functions only.';

REVOKE ALL ON FUNCTION public.move_booking(UUID, UUID, TIMESTAMPTZ, TIMESTAMPTZ, TIMESTAMPTZ, BOOLEAN) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.move_booking(UUID, UUID, TIMESTAMPTZ, TIMESTAMPTZ, TIMESTAMPTZ, BOOLEAN) TO service_role;
