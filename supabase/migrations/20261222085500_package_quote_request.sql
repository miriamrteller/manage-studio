-- How clients book each package (owner, 22 Dec 2026: "Build classes, bookings and quotes as drawn").
--
--   quote_request  – true: clients ask for a quote (request → quote → deposit → balance).
--                    false: not a quote; online_booking says pick a time, or send an enquiry.
--                    NULL (every package today): follow the studio's ticks, as before, so a
--                    studio with Projects ticked takes quote requests. Nothing changes for any
--                    studio until it picks a setting on a package.
-- The rule that reads it is written once: packages/shared/src/packageBooking.ts.

ALTER TABLE offerings
  ADD COLUMN IF NOT EXISTS quote_request BOOLEAN;

COMMENT ON COLUMN offerings.quote_request IS
  'Appointment packages: true = clients ask for a quote; false = book a time or enquire (online_booking); NULL = follow the studio''s Projects tick.';

-- ── Public booking list: also says whether a package takes quote requests ──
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
  quote_request  BOOLEAN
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
    o.quote_request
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
