-- =============================================================================
-- "Keep the times next to a booking free" (owner, 1 Jan 2027: "once one is booked, remove the one
-- before and after as well"). A studio setting, off for every studio until it is ticked.
--
-- When it is on, a booking or a hold also takes the time of one more appointment on each side of
-- it: the package's length plus the studio's gap between appointments. Times the studio blocks
-- itself are not widened.
--
-- create_scheduling_hold now takes a time only if get_available_slots offers it (under the studio's
-- lock, so two people can't take times side by side at the same moment). Before, it checked only
-- clashes and dates, so a request made by hand could hold a time the page never offers: inside the
-- gap between appointments, off the studio's hours, or inside the notice.
--
-- DEPENDENCIES: 20261229150000_booking_dates_free_codes.sql
-- =============================================================================

SET lock_timeout = '10s';

ALTER TABLE tenant_scheduling_settings
  ADD COLUMN IF NOT EXISTS keep_next_free BOOLEAN NOT NULL DEFAULT false;
COMMENT ON COLUMN tenant_scheduling_settings.keep_next_free IS
  'A booking also keeps the time of one appointment before it and one after it free. Off = bookings can sit next to each other.';

-- ── Free times: a booking or a hold also takes the time either side of it, when the studio asks ──
CREATE OR REPLACE FUNCTION public.get_available_slots(
  p_subdomain   TEXT,
  p_offering_id UUID,
  p_date        DATE
)
RETURNS TABLE (
  starts_at TIMESTAMPTZ,
  ends_at   TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tenant_id  UUID;
  v_settings   tenant_scheduling_settings%ROWTYPE;
  v_duration   INT;
  v_step       INT;
  v_min_start  TIMESTAMPTZ;
  v_max_date   DATE;
  v_day_count  INT;
  v_pad        INTERVAL;
BEGIN
  IF p_subdomain IS NULL OR trim(p_subdomain) = '' THEN
    RAISE EXCEPTION 'p_subdomain is required';
  END IF;

  SELECT t.id INTO v_tenant_id FROM tenants t WHERE t.subdomain = trim(p_subdomain) LIMIT 1;
  IF v_tenant_id IS NULL THEN RETURN; END IF;

  SELECT * INTO v_settings FROM tenant_scheduling_settings WHERE tenant_id = v_tenant_id;
  IF NOT FOUND OR NOT v_settings.is_booking_enabled THEN RETURN; END IF;

  SELECT COALESCE(o.duration_mins, v_settings.slot_duration_mins) INTO v_duration
  FROM offerings o
  WHERE o.id = p_offering_id AND o.tenant_id = v_tenant_id
    AND o.offering_type = 'appointment' AND o.status = 'active'
    AND o.is_public AND o.online_booking AND o.price_display <> 'on_request';
  IF v_duration IS NULL THEN RETURN; END IF;

  v_step := v_duration + v_settings.buffer_mins;
  -- One more appointment's time on each side of every booking and hold.
  v_pad := CASE WHEN v_settings.keep_next_free THEN make_interval(mins => v_step) ELSE interval '0' END;
  v_min_start := now() + make_interval(hours => v_settings.advance_notice_hrs);
  v_max_date := ((now() AT TIME ZONE 'Asia/Jerusalem')::date + v_settings.booking_window_days);

  IF p_date > v_max_date OR p_date < (now() AT TIME ZONE 'Asia/Jerusalem')::date THEN
    RETURN;
  END IF;
  -- The studio's own run of dates: no times before its first day or after its last day.
  IF p_date < v_settings.bookable_from OR p_date > v_settings.bookable_until THEN
    RETURN;
  END IF;

  IF v_settings.max_per_day IS NOT NULL THEN
    SELECT
      (SELECT count(*) FROM engagements e
        WHERE e.tenant_id = v_tenant_id
          AND e.booked_starts_at IS NOT NULL
          AND e.status IN ('pending_payment','active','pending_waiver')
          AND (e.booked_starts_at AT TIME ZONE 'Asia/Jerusalem')::date = p_date)
      +
      (SELECT count(*) FROM scheduling_holds h
        WHERE h.tenant_id = v_tenant_id
          AND h.released_at IS NULL AND h.engagement_id IS NULL AND h.expires_at > now()
          AND (h.starts_at AT TIME ZONE 'Asia/Jerusalem')::date = p_date)
    INTO v_day_count;

    IF v_day_count >= v_settings.max_per_day THEN RETURN; END IF;
  END IF;

  RETURN QUERY
  WITH hrs AS (
    -- The studio's own hours for this weekday.
    SELECT h.start_time, h.end_time
    FROM tenant_scheduling_hours h
    WHERE h.tenant_id = v_tenant_id
      AND h.is_active = true
      AND h.day_of_week = EXTRACT(DOW FROM p_date)::int
    UNION ALL
    -- No hours set at all: Sunday to Thursday, 09:00 to 18:00.
    SELECT TIME '09:00', TIME '18:00'
    WHERE EXTRACT(DOW FROM p_date)::int BETWEEN 0 AND 4
      AND NOT EXISTS (
        SELECT 1 FROM tenant_scheduling_hours h2
        WHERE h2.tenant_id = v_tenant_id AND h2.is_active = true
      )
  ),
  candidates AS (
    SELECT gs AS slot_start,
           gs + make_interval(mins => v_duration) AS slot_end
    FROM hrs h
    CROSS JOIN LATERAL generate_series(
      ((p_date + h.start_time) AT TIME ZONE 'Asia/Jerusalem'),
      ((p_date + h.end_time)   AT TIME ZONE 'Asia/Jerusalem') - make_interval(mins => v_duration),
      make_interval(mins => v_step)
    ) AS gs
  )
  SELECT c.slot_start, c.slot_end
  FROM candidates c
  WHERE c.slot_start >= v_min_start
    AND NOT EXISTS (
      SELECT 1 FROM scheduling_holds hd
      WHERE hd.tenant_id = v_tenant_id
        AND hd.released_at IS NULL AND hd.expires_at > now()
        AND hd.starts_at < c.slot_end + v_pad AND hd.ends_at > c.slot_start - v_pad
    )
    AND NOT EXISTS (
      SELECT 1 FROM engagements e
      WHERE e.tenant_id = v_tenant_id
        AND e.booked_starts_at IS NOT NULL
        AND e.status IN ('pending_payment','active','pending_waiver')
        AND e.booked_starts_at < c.slot_end + v_pad AND e.booked_ends_at > c.slot_start - v_pad
    )
    AND NOT EXISTS (
      SELECT 1 FROM scheduling_blocks b
      WHERE b.tenant_id = v_tenant_id
        AND b.start_time < c.slot_end AND b.end_time > c.slot_start
    )
  ORDER BY c.slot_start;
END;
$$;

-- ── Holds: only a time the booking page offers (one rule, so the two can't drift apart) ──
CREATE OR REPLACE FUNCTION create_scheduling_hold(
  p_subdomain    TEXT,
  p_offering_id  UUID,
  p_starts_at    TIMESTAMPTZ,
  p_ends_at      TIMESTAMPTZ,
  p_client_name  TEXT,
  p_client_email TEXT,
  p_client_phone TEXT DEFAULT NULL
)
RETURNS TABLE (
  hold_id    UUID,
  expires_at TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tenant_id UUID;
  v_settings  tenant_scheduling_settings%ROWTYPE;
  v_expires   TIMESTAMPTZ;
  v_hold_id   UUID;
BEGIN
  IF p_ends_at <= p_starts_at THEN RAISE EXCEPTION 'invalid slot range'; END IF;

  SELECT t.id INTO v_tenant_id FROM tenants t WHERE t.subdomain = trim(p_subdomain) LIMIT 1;
  IF v_tenant_id IS NULL THEN RAISE EXCEPTION 'tenant not found'; END IF;

  SELECT * INTO v_settings FROM tenant_scheduling_settings WHERE tenant_id = v_tenant_id;
  IF NOT FOUND OR NOT v_settings.is_booking_enabled THEN RAISE EXCEPTION 'booking not enabled'; END IF;

  PERFORM 1 FROM offerings o
  WHERE o.id = p_offering_id AND o.tenant_id = v_tenant_id
    AND o.offering_type = 'appointment' AND o.status = 'active'
    AND o.is_public AND o.online_booking AND o.price_display <> 'on_request';
  IF NOT FOUND THEN RAISE EXCEPTION 'offering not bookable'; END IF;

  PERFORM pg_advisory_xact_lock(hashtext(v_tenant_id::text));

  -- One rule for both: a time can be held only if the booking page offers it right now, so the
  -- studio's hours, gap between appointments, notice, dates, daily limit, blocked times and the
  -- times next to a booking all hold here too (a request made by hand included).
  IF NOT EXISTS (
    SELECT 1 FROM get_available_slots(p_subdomain, p_offering_id, (p_starts_at AT TIME ZONE 'Asia/Jerusalem')::date) s
    WHERE s.starts_at = p_starts_at AND s.ends_at = p_ends_at
  ) THEN
    RAISE EXCEPTION 'slot no longer available';
  END IF;

  v_expires := now() + make_interval(mins => v_settings.hold_expiry_mins);

  INSERT INTO scheduling_holds (
    tenant_id, offering_id, starts_at, ends_at, expires_at, client_name, client_email, client_phone
  ) VALUES (
    v_tenant_id, p_offering_id, p_starts_at, p_ends_at, v_expires, p_client_name, p_client_email, p_client_phone
  ) RETURNING id INTO v_hold_id;

  hold_id := v_hold_id;
  expires_at := v_expires;
  RETURN NEXT;
END;
$$;

