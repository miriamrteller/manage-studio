-- =============================================================================
-- Booking at a time, more for every studio (owner, 29 Dec 2026: "if enhancing make it enhance for
-- everyone"). Everything starts empty or off, so nothing changes until a studio uses it.
--
--   tenant_scheduling_settings  first and last day clients can book; money back on a cancel in time
--   offerings                   video call link; the name, a question and its answers per language;
--                               let the time go when the client doesn't pay
--   engagements                 the answer the client picked
--   class_discount_coupons      "Free" (percent, 100) and "Only for this email"
--
-- DEPENDENCIES: 20261124143103_package_booking_options.sql, 20261217130818_discount_totals_from_lines.sql,
--               20261222085500_package_quote_request.sql
-- =============================================================================

ALTER TABLE tenant_scheduling_settings
  ADD COLUMN IF NOT EXISTS bookable_from  DATE,
  ADD COLUMN IF NOT EXISTS bookable_until DATE,
  ADD COLUMN IF NOT EXISTS refund_on_client_cancel BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE tenant_scheduling_settings
  ADD CONSTRAINT tenant_scheduling_settings_bookable_dates CHECK (bookable_until >= bookable_from);

COMMENT ON COLUMN tenant_scheduling_settings.bookable_from IS
  'First day clients can book online (Israel date). NULL = no limit.';
COMMENT ON COLUMN tenant_scheduling_settings.bookable_until IS
  'Last day clients can book online (Israel date). NULL = no limit. After it, the booking page says booking is closed.';
COMMENT ON COLUMN tenant_scheduling_settings.refund_on_client_cancel IS
  'A client who cancels before the late-cancel time gets the whole payment back, by itself.';

ALTER TABLE offerings
  ADD COLUMN IF NOT EXISTS video_link TEXT,
  ADD COLUMN IF NOT EXISTS booking_texts JSONB,
  ADD COLUMN IF NOT EXISTS release_unpaid BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE offerings
  ADD CONSTRAINT offerings_video_link_https CHECK (video_link ~ '^https://[^[:space:]]+$' AND length(video_link) <= 500),
  ADD CONSTRAINT offerings_booking_texts_object CHECK (jsonb_typeof(booking_texts) = 'object');

COMMENT ON COLUMN offerings.video_link IS
  'Appointment packages: where the video call is. Shown only to people who booked.';
COMMENT ON COLUMN offerings.booking_texts IS
  'Appointment packages, words per language: {"name": {"en","he"}, "question": {"en","he"}, "answers": [{"en","he"}]}. Rule: packages/shared/src/bookingTexts.ts.';
COMMENT ON COLUMN offerings.release_unpaid IS
  'Appointment packages: a booking not paid by the end of its hold is cancelled and its time is free again. Off = the booking is kept (the default for every studio).';

ALTER TABLE engagements ADD COLUMN IF NOT EXISTS booking_answer JSONB;
COMMENT ON COLUMN engagements.booking_answer IS
  'What the client picked when booking, as it read then: {"question": {"en","he"}, "answer": {"en","he"}}.';

ALTER TABLE class_discount_coupons ADD COLUMN IF NOT EXISTS only_email TEXT;
ALTER TABLE class_discount_coupons
  DROP CONSTRAINT IF EXISTS class_discount_coupons_percent_range;
ALTER TABLE class_discount_coupons
  ADD CONSTRAINT class_discount_coupons_percent_range CHECK (unit <> 'percent' OR value <= 90 OR value = 100),
  ADD CONSTRAINT class_discount_coupons_only_email CHECK (only_email = lower(btrim(only_email)) AND position('@' IN only_email) > 1);
COMMENT ON COLUMN class_discount_coupons.only_email IS
  'The code works only for the client with this email (their own, or a parent''s). NULL = anyone.';

-- "Free" is kept as 100 percent. Written once here and in packages/shared/src/freeCoupon.ts.
CREATE OR REPLACE FUNCTION private.coupon_is_free(p_unit TEXT, p_value INT)
RETURNS BOOLEAN LANGUAGE sql IMMUTABLE SET search_path = public AS $$ SELECT p_unit = 'percent' AND p_value = 100 $$;
REVOKE ALL ON FUNCTION private.coupon_is_free(TEXT, INT) FROM PUBLIC, anon, authenticated;

-- A booking the client missed has used its code; one cancelled before it gives the code back.
CREATE OR REPLACE FUNCTION private.coupon_uses(p_coupon UUID, p_skip_engagement UUID, p_skip_request UUID)
RETURNS INT
LANGUAGE sql
STABLE
SET search_path = public
AS $$
  SELECT (SELECT count(*) FROM engagements
          WHERE coupon_id = p_coupon AND id IS DISTINCT FROM p_skip_engagement
            AND (status NOT IN ('cancelled', 'withdrawn') OR cancellation_reason = 'no_show'))::INT
       + (SELECT count(DISTINCT CASE WHEN shop_order_id IS NULL AND class_card_id IS NULL THEN engagement_id ELSE id END)
          FROM job_payment_requests
          WHERE coupon_id = p_coupon AND id IS DISTINCT FROM p_skip_request AND status <> 'cancelled')::INT;
$$;
REVOKE ALL ON FUNCTION private.coupon_uses(UUID, UUID, UUID) FROM PUBLIC, anon, authenticated;

-- ── Free times: only inside the studio's first and last day ──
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
        AND hd.starts_at < c.slot_end AND hd.ends_at > c.slot_start
    )
    AND NOT EXISTS (
      SELECT 1 FROM engagements e
      WHERE e.tenant_id = v_tenant_id
        AND e.booked_starts_at IS NOT NULL
        AND e.status IN ('pending_payment','active','pending_waiver')
        AND e.booked_starts_at < c.slot_end AND e.booked_ends_at > c.slot_start
    )
    AND NOT EXISTS (
      SELECT 1 FROM scheduling_blocks b
      WHERE b.tenant_id = v_tenant_id
        AND b.start_time < c.slot_end AND b.end_time > c.slot_start
    )
  ORDER BY c.slot_start;
END;
$$;

-- ── Holds: same check ──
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

  IF (p_starts_at AT TIME ZONE 'Asia/Jerusalem')::date < v_settings.bookable_from
     OR (p_starts_at AT TIME ZONE 'Asia/Jerusalem')::date > v_settings.bookable_until THEN
    RAISE EXCEPTION 'slot no longer available';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext(v_tenant_id::text));

  IF EXISTS (
    SELECT 1 FROM scheduling_holds hd
    WHERE hd.tenant_id = v_tenant_id AND hd.released_at IS NULL AND hd.expires_at > now()
      AND hd.starts_at < p_ends_at AND hd.ends_at > p_starts_at
  ) OR EXISTS (
    SELECT 1 FROM engagements e
    WHERE e.tenant_id = v_tenant_id AND e.booked_starts_at IS NOT NULL
      AND e.status IN ('pending_payment','active','pending_waiver')
      AND e.booked_starts_at < p_ends_at AND e.booked_ends_at > p_starts_at
  ) OR EXISTS (
    SELECT 1 FROM scheduling_blocks b
    WHERE b.tenant_id = v_tenant_id AND b.start_time < p_ends_at AND b.end_time > p_starts_at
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

-- ── Public booking list: also the words per language, the dates and the cancelling rule ──
DROP FUNCTION IF EXISTS get_bookable_offerings_by_subdomain(TEXT);

CREATE FUNCTION get_bookable_offerings_by_subdomain(p_subdomain TEXT)
RETURNS TABLE (
  id             UUID,
  name           TEXT,
  duration_mins  INT,
  price_minor    INT,
  currency       TEXT,
  location       TEXT,
  online_booking BOOLEAN,
  price_display  TEXT,
  quote_request  BOOLEAN,
  booking_texts  JSONB,
  has_video_link BOOLEAN,
  release_unpaid BOOLEAN,
  hold_expiry_mins INT,
  bookable_from  DATE,
  bookable_until DATE,
  booking_closed BOOLEAN,
  refund_on_client_cancel BOOLEAN,
  late_cancel_hours INT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF p_subdomain IS NULL OR trim(p_subdomain) = '' THEN
    RAISE EXCEPTION 'p_subdomain is required';
  END IF;

  RETURN QUERY
  SELECT
    o.id,
    o.name,
    COALESCE(o.duration_mins, s.slot_duration_mins) AS duration_mins,
    -- "Price on request" never sends the price to the public page.
    CASE WHEN o.price_display = 'on_request' THEN NULL ELSE o.price_minor END AS price_minor,
    o.currency,
    o.location,
    (o.online_booking AND o.price_display <> 'on_request') AS online_booking,
    o.price_display,
    o.quote_request,
    o.booking_texts,
    -- Whether it is a video call; the link itself goes only to people who booked.
    (o.video_link IS NOT NULL),
    o.release_unpaid,
    s.hold_expiry_mins,
    s.bookable_from,
    s.bookable_until,
    -- The last day has passed, or is too close for the notice the studio asks for.
    COALESCE(s.bookable_until
      < ((now() + make_interval(hours => s.advance_notice_hrs)) AT TIME ZONE 'Asia/Jerusalem')::date, false),
    s.refund_on_client_cancel,
    s.late_cancel_hours
  FROM offerings o
  JOIN tenants t ON t.id = o.tenant_id
  LEFT JOIN tenant_scheduling_settings s ON s.tenant_id = t.id
  WHERE t.subdomain = trim(p_subdomain)
    AND o.offering_type = 'appointment'
    AND o.status = 'active'
    AND o.is_public = true
    AND COALESCE(s.is_booking_enabled, false) = true;
END;
$$;

REVOKE ALL ON FUNCTION get_bookable_offerings_by_subdomain(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION get_bookable_offerings_by_subdomain(TEXT) TO anon;
GRANT EXECUTE ON FUNCTION get_bookable_offerings_by_subdomain(TEXT) TO authenticated;

-- ── Coupon codes: "Free" and "Only for this email" ──
CREATE OR REPLACE FUNCTION public.apply_class_coupon(p_engagement_id UUID, p_code TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_eng     engagements%ROWTYPE;
  v_offering RECORD;
  v_coupon  class_discount_coupons%ROWTYPE;
  v_code    TEXT := upper(btrim(COALESCE(p_code, '')));
  v_lines   JSONB;
  v_total   INT;
  v_max     INT;
  v_amount  INT;
  v_first   BOOLEAN;
  v_used    INT;
  v_free    BOOLEAN;
  v_today   DATE := (now() AT TIME ZONE 'Asia/Jerusalem')::date;
BEGIN
  SELECT * INTO v_eng FROM engagements WHERE id = p_engagement_id FOR UPDATE;
  IF NOT FOUND OR v_eng.status <> 'pending_payment' THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'not_payable');
  END IF;

  SELECT offering_type, price_minor INTO v_offering FROM offerings WHERE id = v_eng.offering_id;
  IF NOT FOUND OR v_offering.offering_type NOT IN ('class', 'appointment') OR v_offering.price_minor <= 0 THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'not_class');
  END IF;

  IF v_code = '' OR NOT private.discounts_on(v_eng.tenant_id) THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'not_found');
  END IF;
  SELECT * INTO v_coupon FROM class_discount_coupons
  WHERE tenant_id = v_eng.tenant_id AND code = v_code AND active
  -- Two people using the last use of a code at the same moment: one at a time.
  FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'not_found');
  END IF;
  IF v_coupon.valid_until IS NOT NULL AND v_today > v_coupon.valid_until THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'expired');
  END IF;
  -- A code for one email works only for that client (their own email, or a parent's).
  IF v_coupon.only_email IS NOT NULL
     AND NOT (v_coupon.only_email = ANY(private.person_contact_emails(v_eng.person_id))) THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'other_email');
  END IF;
  v_free := private.coupon_is_free(v_coupon.unit, v_coupon.value);
  -- "Free" makes one booking at a time free; it never makes a class free.
  IF v_free AND (v_offering.offering_type <> 'appointment' OR v_eng.booked_starts_at IS NULL) THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'bookings_only');
  END IF;
  IF v_coupon.max_uses IS NOT NULL THEN
    v_used := private.coupon_uses(v_coupon.id, v_eng.id, NULL);
    IF v_used >= v_coupon.max_uses THEN
      RETURN jsonb_build_object('ok', false, 'reason', 'used_up');
    END IF;
  END IF;

  -- The automatic lines stay as they are; any earlier coupon comes off.
  SELECT COALESCE(jsonb_agg(l ORDER BY n), '[]'::jsonb),
         COALESCE(sum((l->>'amount_minor')::INT), 0)
  INTO v_lines, v_total
  FROM jsonb_array_elements(v_eng.discount_lines) WITH ORDINALITY AS t(l, n)
  WHERE l->>'kind' <> 'coupon';

  SELECT max_total_percent INTO v_max FROM class_discount_settings WHERE tenant_id = v_eng.tenant_id;
  v_max := COALESCE(v_max, 30);
  -- Free is the whole price, whatever the studio's maximum discount is.
  v_amount := CASE WHEN v_free THEN greatest(0, v_offering.price_minor - v_total) ELSE least(
    private.class_discount_amount(v_offering.price_minor, v_coupon.unit, v_coupon.value),
    greatest(0, floor(v_offering.price_minor * v_max / 100.0)::INT - v_total)) END;
  IF v_amount <= 0 THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'at_maximum');
  END IF;
  v_first := v_coupon.applies_to = 'first_payment';

  PERFORM set_config('opalswift.applying_class_coupon', 'on', true);
  UPDATE engagements SET
    coupon_id = v_coupon.id,
    discount_lines = v_lines || jsonb_strip_nulls(jsonb_build_object(
      'kind', 'coupon', 'amount_minor', v_amount, 'code', v_coupon.code,
      'first_only', CASE WHEN v_first THEN true END))
  WHERE id = v_eng.id;
  PERFORM set_config('opalswift.applying_class_coupon', 'off', true);

  RETURN jsonb_build_object('ok', true, 'amount_minor', v_amount, 'first_only', v_first);
END;
$$;

CREATE OR REPLACE FUNCTION public.apply_request_coupon(p_token TEXT, p_code TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_req     job_payment_requests%ROWTYPE;
  v_coupon  class_discount_coupons%ROWTYPE;
  v_code    TEXT := upper(btrim(COALESCE(p_code, '')));
  v_today   DATE := (now() AT TIME ZONE 'Asia/Jerusalem')::date;
  v_person  UUID;
  v_emails  TEXT[];
  v_own     BOOLEAN;
  v_used    INT;
  v_target  RECORD;
  v_lines   JSONB;
  v_total   INT;
  v_amount  INT := 0;
BEGIN
  SELECT * INTO v_req FROM job_payment_requests WHERE public_token = p_token FOR UPDATE;
  IF NOT FOUND OR v_req.status NOT IN ('pending', 'sent') THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'not_payable');
  END IF;
  IF v_code = '' OR NOT private.discounts_on(v_req.tenant_id) THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'not_found');
  END IF;
  SELECT * INTO v_coupon FROM class_discount_coupons
  WHERE tenant_id = v_req.tenant_id AND code = v_code AND active
  FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'not_found');
  END IF;
  IF v_coupon.valid_until IS NOT NULL AND v_today > v_coupon.valid_until THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'expired');
  END IF;
  IF private.coupon_is_free(v_coupon.unit, v_coupon.value) THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'bookings_only');
  END IF;
  SELECT person_id INTO v_person FROM engagements WHERE id = v_req.engagement_id;
  v_emails := CASE WHEN v_person IS NULL THEN '{}'::TEXT[] ELSE private.person_contact_emails(v_person) END;
  IF v_coupon.only_email IS NOT NULL AND NOT (v_coupon.only_email = ANY(v_emails)) THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'other_email');
  END IF;
  v_own := v_req.shop_order_id IS NOT NULL OR v_req.class_card_id IS NOT NULL;
  IF v_coupon.max_uses IS NOT NULL THEN
    v_used := private.coupon_uses(v_coupon.id, NULL, v_req.id)
            - CASE WHEN NOT v_own AND EXISTS (
                SELECT 1 FROM job_payment_requests
                WHERE engagement_id = v_req.engagement_id AND coupon_id = v_coupon.id AND id <> v_req.id
                  AND status <> 'cancelled' AND shop_order_id IS NULL AND class_card_id IS NULL)
              THEN 1 ELSE 0 END;
    IF v_used >= v_coupon.max_uses THEN
      RETURN jsonb_build_object('ok', false, 'reason', 'used_up');
    END IF;
  END IF;

  PERFORM set_config('opalswift.applying_class_coupon', 'on', true);
  FOR v_target IN
    SELECT * FROM job_payment_requests r
    WHERE r.id = v_req.id
       OR (v_coupon.unit = 'percent' AND NOT v_own
           AND r.engagement_id = v_req.engagement_id AND r.status IN ('pending', 'sent')
           AND r.shop_order_id IS NULL AND r.class_card_id IS NULL)
    ORDER BY (r.id = v_req.id) DESC, r.created_at
  LOOP
    v_lines := private.request_discount_lines(
      v_target.tenant_id, COALESCE(v_target.list_amount_minor, v_target.amount_minor), v_emails, v_coupon.id,
      -- keep a fixed client discount where it already is
      NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_target.discount_lines) l WHERE l->>'kind' = 'client')
        AND EXISTS (SELECT 1 FROM job_payment_requests o, jsonb_array_elements(o.discount_lines) l
                    WHERE NOT v_own AND o.engagement_id = v_target.engagement_id AND o.id <> v_target.id
                      AND o.status <> 'cancelled' AND l->>'kind' = 'client'));
    SELECT COALESCE(sum((l->>'amount_minor')::INT), 0) INTO v_total FROM jsonb_array_elements(v_lines) l;
    IF v_target.id = v_req.id THEN
      SELECT COALESCE(sum((l->>'amount_minor')::INT), 0) INTO v_amount
      FROM jsonb_array_elements(v_lines) l WHERE l->>'kind' = 'coupon';
      IF v_amount <= 0 THEN
        PERFORM set_config('opalswift.applying_class_coupon', 'off', true);
        RETURN jsonb_build_object('ok', false, 'reason', 'at_maximum');
      END IF;
    END IF;
    UPDATE job_payment_requests SET
      list_amount_minor = COALESCE(v_target.list_amount_minor, v_target.amount_minor),
      amount_minor = COALESCE(v_target.list_amount_minor, v_target.amount_minor) - v_total,
      discount_lines = v_lines,
      coupon_id = v_coupon.id
    WHERE id = v_target.id;
  END LOOP;
  PERFORM set_config('opalswift.applying_class_coupon', 'off', true);

  RETURN jsonb_build_object('ok', true, 'amount_minor', v_amount, 'first_only', false);
END;
$$;

-- ── The reminder the day before: the video link and what they picked ──
DROP FUNCTION IF EXISTS list_due_appointment_reminders(TIMESTAMPTZ, INT);
CREATE FUNCTION list_due_appointment_reminders(p_now TIMESTAMPTZ DEFAULT now(), p_days_before INT DEFAULT 1)
RETURNS TABLE (
  tenant_id UUID, engagement_id UUID, person_id UUID, recipient_person_id UUID,
  recipient_email TEXT, recipient_name TEXT,
  starts_at TIMESTAMPTZ, ends_at TIMESTAMPTZ, location TEXT, offering_name TEXT,
  video_link TEXT, booking_texts JSONB, booking_answer JSONB
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
#variable_conflict use_column
DECLARE
  v_day DATE := (p_now AT TIME ZONE 'Asia/Jerusalem')::date + p_days_before;
BEGIN
  RETURN QUERY
  SELECT e.tenant_id, e.id, e.person_id, COALESCE(pp.id, p.id),
         COALESCE(pp.email, p.email), COALESCE(pp.name, p.name),
         e.booked_starts_at, e.booked_ends_at, NULLIF(trim(o.location), ''), o.name,
         o.video_link, o.booking_texts, e.booking_answer
  FROM engagements e
  JOIN offerings o     ON o.id = e.offering_id AND o.offering_type = 'appointment'
  JOIN people p        ON p.id = e.person_id
  LEFT JOIN accounts a ON a.id = p.account_id
  LEFT JOIN people pp  ON pp.id = a.person_id
  WHERE e.booked_starts_at IS NOT NULL
    AND (e.booked_starts_at AT TIME ZONE 'Asia/Jerusalem')::date = v_day
    AND e.booked_starts_at > p_now
    AND e.status IN ('active', 'pending_payment', 'pending_waiver')
    AND COALESCE(p.status, 'active') = 'active'
    AND NOT EXISTS (SELECT 1 FROM job_details jd WHERE jd.engagement_id = e.id)
    AND NOT EXISTS (
      SELECT 1 FROM scheduling_holds h
      WHERE h.engagement_id = e.id AND h.released_at IS NULL AND h.expires_at > p_now)
    AND NULLIF(trim(COALESCE(pp.email, p.email)), '') IS NOT NULL
    AND is_automatic_email_enabled(e.tenant_id, 'appointment_reminder')
    AND NOT EXISTS (
      SELECT 1 FROM automatic_email_log l
      WHERE l.email_key = 'appointment_reminder' AND l.engagement_id = e.id
        AND (l.status = 'sent' OR l.attempts >= 3))
  LIMIT 200;
END;
$$;
REVOKE ALL ON FUNCTION list_due_appointment_reminders(TIMESTAMPTZ, INT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION list_due_appointment_reminders(TIMESTAMPTZ, INT) TO service_role;
