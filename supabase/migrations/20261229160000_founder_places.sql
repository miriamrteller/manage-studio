-- Founder places and the set-up call (owner, 28 and 29 Dec 2026).
--
-- A founder place: a lower price for a studio's first plan (3 monthly payments, or the whole first
-- year at 12 times the monthly price) and a free set-up call. The platform owner gives it to one
-- email address in Platform → Billing, as a code for that address alone. Never on the website.
-- How many places there are and the price are data the owner sets there (never in code). The price
-- is charged and ended by the joining price's own machinery (platform_payments.joining_price_agorot
-- → studio_subscriptions.joining_price_until).
--
-- The set-up call is an ordinary booking package in HQ. The owner picks which one it is, a new
-- studio's set-up steps offer it, and what was paid for it comes off the first plan payment once.
-- A founder's free call is an ordinary "Free" coupon in HQ, for the same address, with the same code.

CREATE TABLE IF NOT EXISTS platform_private_offer (
  singleton      BOOLEAN PRIMARY KEY DEFAULT true CHECK (singleton),
  monthly_agorot INT  NOT NULL CHECK (monthly_agorot > 100),
  places         INT  NOT NULL CHECK (places >= 0),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
COMMENT ON TABLE platform_private_offer IS
  'The founder price and how many places there are. Changing it never changes a place already given. Platform-only.';

CREATE TABLE IF NOT EXISTS platform_private_codes (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code           TEXT NOT NULL UNIQUE CHECK (code ~ '^[A-Z0-9]+(-[A-Z0-9]+)*$' AND length(code) BETWEEN 6 AND 40),
  email          TEXT NOT NULL CHECK (email = lower(btrim(email)) AND position('@' IN email) > 1),
  monthly_agorot INT  NOT NULL CHECK (monthly_agorot > 100),
  last_day       DATE NOT NULL,
  coupon_id      UUID REFERENCES class_discount_coupons(id) ON DELETE SET NULL,
  invited_at     TIMESTAMPTZ,
  ended_at       TIMESTAMPTZ,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
COMMENT ON TABLE platform_private_codes IS
  'One founder place, for one email address, at the price it was given. coupon_id: its free set-up call in HQ. Platform-only.';
CREATE UNIQUE INDEX IF NOT EXISTS platform_private_codes_one_running ON platform_private_codes (email) WHERE ended_at IS NULL;
CREATE INDEX IF NOT EXISTS platform_private_codes_coupon ON platform_private_codes (coupon_id);

CREATE TABLE IF NOT EXISTS platform_private_claims (
  tenant_id  UUID PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
  code_id    UUID NOT NULL UNIQUE REFERENCES platform_private_codes(id) ON DELETE CASCADE,
  held_until TIMESTAMPTZ NOT NULL,
  claimed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
COMMENT ON TABLE platform_private_claims IS
  'The studio that used a founder code. Its price is held until held_until, and the place is its own for good once it pays. Platform-only.';

CREATE TABLE IF NOT EXISTS platform_setup_calls (
  offering_id UUID PRIMARY KEY REFERENCES offerings(id) ON DELETE CASCADE,
  current     BOOLEAN NOT NULL DEFAULT true,
  chosen_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
COMMENT ON TABLE platform_setup_calls IS
  'HQ packages that are, or were, the set-up call. The current one is offered; a payment for any of them comes off a first plan payment. Platform-only.';
CREATE UNIQUE INDEX IF NOT EXISTS platform_setup_calls_one_current ON platform_setup_calls (current) WHERE current;

ALTER TABLE platform_payments
  ADD COLUMN IF NOT EXISTS private_offer BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS setup_call_agorot INT NOT NULL DEFAULT 0 CHECK (setup_call_agorot >= 0),
  ADD COLUMN IF NOT EXISTS setup_call_payment_id UUID REFERENCES payments(id) ON DELETE SET NULL;
COMMENT ON COLUMN platform_payments.private_offer IS 'This first payment was taken at a founder place''s price (platform_private_claims).';
COMMENT ON COLUMN platform_payments.setup_call_agorot IS 'Taken off amount_agorot: what the studio had paid for its set-up call (setup_call_payment_id, in HQ).';
CREATE INDEX IF NOT EXISTS platform_payments_setup_call ON platform_payments (setup_call_payment_id) WHERE setup_call_payment_id IS NOT NULL;

ALTER TABLE platform_private_offer  ENABLE ROW LEVEL SECURITY;
ALTER TABLE platform_private_codes  ENABLE ROW LEVEL SECURITY;
ALTER TABLE platform_private_claims ENABLE ROW LEVEL SECURITY;
ALTER TABLE platform_setup_calls    ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON platform_private_offer, platform_private_codes, platform_private_claims, platform_setup_calls FROM PUBLIC, anon, authenticated;
GRANT ALL ON platform_private_offer, platform_private_codes, platform_private_claims, platform_setup_calls TO service_role;

-- ── Shared reads ─────────────────────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION private.platform_hq_tenant()
RETURNS UUID LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT id FROM tenants WHERE subdomain = 'hq';
$$;
REVOKE ALL ON FUNCTION private.platform_hq_tenant() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.platform_owner_only()
RETURNS VOID LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT coalesce(is_super_admin(), false) THEN
    RAISE EXCEPTION 'platform owner only' USING ERRCODE = 'insufficient_privilege';
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION private.platform_owner_only() FROM PUBLIC, anon, authenticated;

-- The studio of the signed-in admin; anyone else is refused.
CREATE OR REPLACE FUNCTION private.my_admin_tenant()
RETURNS UUID LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_tenant UUID := get_my_tenant_id();
BEGIN
  IF v_tenant IS NULL OR NOT EXISTS (
    SELECT 1 FROM user_profiles WHERE id = auth.uid() AND tenant_id = v_tenant AND 'tenant_admin' = ANY(role)
  ) THEN
    RAISE EXCEPTION 'tenant_admin role required' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN v_tenant;
END;
$$;
REVOKE ALL ON FUNCTION private.my_admin_tenant() FROM PUBLIC, anon, authenticated;

-- The addresses a studio is known by: its admins' own, and its contact address.
CREATE OR REPLACE FUNCTION private.studio_emails(p_tenant UUID)
RETURNS TEXT[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(array_agg(DISTINCT lower(btrim(x.email))) FILTER (WHERE btrim(coalesce(x.email, '')) <> ''), '{}')
    FROM (
      SELECT email FROM user_profiles
       WHERE tenant_id = p_tenant AND 'tenant_admin' = ANY(role) AND NOT is_platform_support
      UNION ALL
      SELECT contact_email FROM tenants WHERE id = p_tenant
    ) x;
$$;
REVOKE ALL ON FUNCTION private.studio_emails(UUID) FROM PUBLIC, anon, authenticated;

-- Whether a studio has paid a plan at its founder price: it keeps its place for good.
CREATE OR REPLACE FUNCTION private.founder_paid(p_tenant UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM platform_payments p
                  WHERE p.tenant_id = p_tenant AND p.private_offer AND p.status = 'succeeded');
$$;
REVOKE ALL ON FUNCTION private.founder_paid(UUID) FROM PUBLIC, anon, authenticated;

-- A place is in use while its code can still be used, while the studio that used it still has the
-- price held, and for good once that studio paid. Otherwise it is back with the free places.
CREATE OR REPLACE FUNCTION private.founder_place_used(p_code platform_private_codes)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(
    (SELECT private.founder_paid(c.tenant_id) OR (p_code.ended_at IS NULL AND c.held_until > now())
       FROM platform_private_claims c WHERE c.code_id = p_code.id),
    p_code.ended_at IS NULL AND (now() AT TIME ZONE 'Asia/Jerusalem')::DATE <= p_code.last_day);
$$;
REVOKE ALL ON FUNCTION private.founder_place_used(platform_private_codes) FROM PUBLIC, anon, authenticated;

-- ── The founder price, for the studio ────────────────────────────────────────────────────────

-- Sign-up page, before there is an account: the price a code gives. Nothing for an unknown, used,
-- ended or out-of-date code. It never says whose code it is.
CREATE OR REPLACE FUNCTION private_offer_by_code(p_code TEXT)
RETURNS TABLE (monthly_agorot INT, free_call BOOLEAN)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT k.monthly_agorot, k.coupon_id IS NOT NULL
    FROM platform_private_codes k
   WHERE k.code = upper(btrim(p_code)) AND private.founder_place_used(k)
     AND NOT EXISTS (SELECT 1 FROM platform_private_claims c WHERE c.code_id = k.id);
$$;
REVOKE ALL ON FUNCTION private_offer_by_code(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private_offer_by_code(TEXT) TO anon, authenticated;

-- The founder price a studio pays if it chooses a plan now: its place is still held, and it never
-- had a paid plan. The plan page and the "Pay" handler both read this.
CREATE OR REPLACE FUNCTION private_offer_for_studio(p_tenant_id UUID)
RETURNS TABLE (monthly_agorot INT)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT k.monthly_agorot
    FROM platform_private_claims c
    JOIN platform_private_codes k ON k.id = c.code_id
   WHERE c.tenant_id = p_tenant_id AND c.held_until > now() AND k.ended_at IS NULL
     AND NOT EXISTS (SELECT 1 FROM platform_payments p
                      WHERE p.tenant_id = p_tenant_id AND p.status = 'succeeded' AND p.live_price);
$$;
REVOKE ALL ON FUNCTION private_offer_for_studio(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private_offer_for_studio(UUID) TO service_role;

CREATE OR REPLACE FUNCTION my_private_offer()
RETURNS TABLE (monthly_agorot INT)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT o.monthly_agorot FROM private_offer_for_studio(private.my_admin_tenant()) o;
$$;
REVOKE ALL ON FUNCTION my_private_offer() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION my_private_offer() TO authenticated;

-- Uses a code for a studio: 'ok', 'unknown_code', 'other_email' (it was given to another address),
-- 'ended' (its last day passed, or another studio used it) or 'not_new' (the studio already had a
-- paid plan, or has a price of its own).
CREATE OR REPLACE FUNCTION claim_private_offer_for(p_tenant_id UUID, p_code TEXT)
RETURNS TEXT
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_code platform_private_codes%ROWTYPE;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('platform_private_offer'));
  IF EXISTS (SELECT 1 FROM private_offer_for_studio(p_tenant_id)) THEN RETURN 'ok'; END IF;
  SELECT * INTO v_code FROM platform_private_codes WHERE code = upper(btrim(p_code));
  IF v_code.id IS NULL THEN RETURN 'unknown_code'; END IF;
  IF NOT v_code.email = ANY(private.studio_emails(p_tenant_id)) THEN RETURN 'other_email'; END IF;
  IF EXISTS (SELECT 1 FROM platform_payments WHERE tenant_id = p_tenant_id AND status = 'succeeded' AND live_price)
     OR EXISTS (SELECT 1 FROM studio_subscriptions WHERE tenant_id = p_tenant_id AND monthly_amount_agorot > 0) THEN
    RETURN 'not_new';
  END IF;
  IF NOT private.founder_place_used(v_code)
     OR EXISTS (SELECT 1 FROM platform_private_claims WHERE code_id = v_code.id) THEN
    RETURN 'ended';
  END IF;
  -- Held through the free trial and the days its pages stay open after it; at least 3 days.
  INSERT INTO platform_private_claims AS c (tenant_id, code_id, held_until)
  SELECT t.id, v_code.id, greatest(coalesce(t.bookings_close_at, t.trial_ends_at, now()), now() + interval '3 days')
    FROM tenants t WHERE t.id = p_tenant_id
  ON CONFLICT (tenant_id) DO UPDATE
    SET code_id = EXCLUDED.code_id, held_until = EXCLUDED.held_until, claimed_at = now();
  RETURN 'ok';
END;
$$;
REVOKE ALL ON FUNCTION claim_private_offer_for(UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION claim_private_offer_for(UUID, TEXT) TO service_role;

-- "I have a code" on the studio's own plan page.
CREATE OR REPLACE FUNCTION claim_private_offer(p_code TEXT)
RETURNS TEXT
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  SELECT claim_private_offer_for(private.my_admin_tenant(), p_code);
$$;
REVOKE ALL ON FUNCTION claim_private_offer(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION claim_private_offer(TEXT) TO authenticated;

-- ── The set-up call ──────────────────────────────────────────────────────────────────────────

-- A founder's free call: a "Free" coupon in HQ for one address, used once, with the place's own
-- code. Made for every running place once the set-up call is chosen, and off when the place ends.
CREATE OR REPLACE FUNCTION private.sync_founder_coupons()
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_hq   UUID := private.platform_hq_tenant();
  v_call BOOLEAN := EXISTS (SELECT 1 FROM platform_setup_calls WHERE current);
  k      platform_private_codes%ROWTYPE;
  v_id   UUID;
BEGIN
  IF v_hq IS NULL THEN RETURN; END IF;
  FOR k IN SELECT * FROM platform_private_codes LOOP
    IF k.coupon_id IS NULL AND v_call AND private.founder_place_used(k) THEN
      INSERT INTO class_discount_coupons (tenant_id, code, unit, value, applies_to, max_uses, only_email, valid_until, note)
      VALUES (v_hq, k.code, 'percent', 100, 'first_payment', 1, k.email, k.last_day, 'Founder place')
      ON CONFLICT (tenant_id, code) DO UPDATE SET updated_at = now()
      RETURNING id INTO v_id;
      UPDATE platform_private_codes SET coupon_id = v_id WHERE id = k.id;
    ELSIF k.coupon_id IS NOT NULL AND k.ended_at IS NOT NULL THEN
      UPDATE class_discount_coupons SET active = false, updated_at = now() WHERE id = k.coupon_id AND active;
    END IF;
  END LOOP;
END;
$$;
REVOKE ALL ON FUNCTION private.sync_founder_coupons() FROM PUBLIC, anon, authenticated;

-- Platform → Billing: HQ's booking packages, and which one is the set-up call.
CREATE OR REPLACE FUNCTION platform_setup_call_choices()
RETURNS TABLE (offering_id UUID, name TEXT, booking_texts JSONB, price_minor INT, currency TEXT, chosen BOOLEAN)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM private.platform_owner_only();
  RETURN QUERY
  SELECT o.id, o.name, o.booking_texts, o.price_minor, o.currency::TEXT,
         EXISTS (SELECT 1 FROM platform_setup_calls s WHERE s.offering_id = o.id AND s.current)
    FROM offerings o
   WHERE o.tenant_id = private.platform_hq_tenant() AND o.offering_type = 'appointment'
     AND (o.status = 'active' OR EXISTS (SELECT 1 FROM platform_setup_calls s WHERE s.offering_id = o.id AND s.current))
   ORDER BY o.name;
END;
$$;
REVOKE ALL ON FUNCTION platform_setup_call_choices() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION platform_setup_call_choices() TO authenticated;

CREATE OR REPLACE FUNCTION save_platform_setup_call(p_offering_id UUID)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM private.platform_owner_only();
  IF p_offering_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM offerings WHERE id = p_offering_id AND offering_type = 'appointment' AND tenant_id = private.platform_hq_tenant()
  ) THEN
    RAISE EXCEPTION 'not a booking package of HQ' USING ERRCODE = 'check_violation';
  END IF;
  UPDATE platform_setup_calls SET current = false WHERE current AND offering_id IS DISTINCT FROM p_offering_id;
  IF p_offering_id IS NOT NULL THEN
    INSERT INTO platform_setup_calls (offering_id) VALUES (p_offering_id)
    ON CONFLICT (offering_id) DO UPDATE SET current = true, chosen_at = now();
  END IF;
  PERFORM private.sync_founder_coupons();
END;
$$;
REVOKE ALL ON FUNCTION save_platform_setup_call(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION save_platform_setup_call(UUID) TO authenticated;

-- Set-up call bookings in HQ made with one of these addresses.
CREATE OR REPLACE FUNCTION private.setup_call_bookings(p_emails TEXT[])
RETURNS TABLE (engagement_id UUID, status TEXT, starts_at TIMESTAMPTZ, ends_at TIMESTAMPTZ, no_show BOOLEAN)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT e.id, e.status::TEXT, e.booked_starts_at, e.booked_ends_at, e.cancellation_reason IS NOT DISTINCT FROM 'no_show'
    FROM engagements e
    JOIN platform_setup_calls s ON s.offering_id = e.offering_id
    JOIN people p ON p.id = e.person_id
   WHERE e.tenant_id = private.platform_hq_tenant() AND lower(btrim(p.email)) = ANY(p_emails);
$$;
REVOKE ALL ON FUNCTION private.setup_call_bookings(TEXT[]) FROM PUBLIC, anon, authenticated;

-- A studio's set-up steps: the call it can book now. Nothing while there is no call, no free time
-- left, or the studio already has one booked (or had one). free_code: its founder place makes it free.
-- comes_off_plan: it has no plan yet, so what it pays comes off its first plan payment.
CREATE OR REPLACE FUNCTION my_setup_call()
RETURNS TABLE (offering_id UUID, subdomain TEXT, name TEXT, booking_texts JSONB, price_minor INT, currency TEXT,
               duration_mins INT, free_code TEXT, email TEXT, comes_off_plan BOOLEAN)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_tenant UUID := private.my_admin_tenant();
  v_today  DATE := (now() AT TIME ZONE 'Asia/Jerusalem')::DATE;
  v_call   UUID;
  v_last   DATE;
  v_code   platform_private_codes%ROWTYPE;
  v_free   BOOLEAN := false;
BEGIN
  SELECT s.offering_id INTO v_call
    FROM platform_setup_calls s JOIN offerings o ON o.id = s.offering_id
   WHERE s.current AND o.status = 'active';
  IF v_call IS NULL OR v_tenant = private.platform_hq_tenant() THEN RETURN; END IF;
  IF EXISTS (SELECT 1 FROM private.setup_call_bookings(private.studio_emails(v_tenant)) b
              WHERE b.no_show OR b.status NOT IN ('cancelled', 'withdrawn', 'pending_payment')) THEN
    RETURN;
  END IF;
  SELECT least(coalesce(bookable_until, 'infinity'::DATE), v_today + booking_window_days) INTO v_last
    FROM tenant_scheduling_settings WHERE tenant_id = private.platform_hq_tenant();
  WHILE v_today <= v_last AND NOT v_free LOOP
    v_free := EXISTS (SELECT 1 FROM get_available_slots('hq', v_call, v_today));
    v_today := v_today + 1;
  END LOOP;
  IF NOT v_free THEN RETURN; END IF;

  SELECT k.* INTO v_code
    FROM platform_private_claims c JOIN platform_private_codes k ON k.id = c.code_id
    JOIN class_discount_coupons d ON d.id = k.coupon_id
   WHERE c.tenant_id = v_tenant AND k.ended_at IS NULL AND d.active
     AND (d.valid_until IS NULL OR d.valid_until >= (now() AT TIME ZONE 'Asia/Jerusalem')::DATE)
     AND private.coupon_uses(d.id, NULL, NULL) < coalesce(d.max_uses, 1);
  RETURN QUERY
  SELECT o.id, 'hq'::TEXT, o.name, o.booking_texts, o.price_minor, o.currency::TEXT, coalesce(o.duration_mins, s.slot_duration_mins),
         v_code.code, coalesce(v_code.email, u.email),
         NOT EXISTS (SELECT 1 FROM platform_payments x WHERE x.tenant_id = v_tenant AND x.status = 'succeeded' AND x.live_price)
    FROM offerings o
    JOIN tenant_scheduling_settings s ON s.tenant_id = o.tenant_id
    JOIN user_profiles u ON u.id = auth.uid()
   WHERE o.id = v_call;
END;
$$;
REVOKE ALL ON FUNCTION my_setup_call() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION my_setup_call() TO authenticated;

-- What a studio paid for its set-up call and hasn't had off a plan payment yet. Only a first plan
-- payment takes it off. In shekels, like every plan payment.
CREATE OR REPLACE FUNCTION setup_call_credit_for(p_tenant_id UUID)
RETURNS TABLE (payment_id UUID, amount_agorot INT)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT p.id, p.total_amount_minor - coalesce(p.refund_amount_minor, 0)
    FROM private.setup_call_bookings(private.studio_emails(p_tenant_id)) b
    JOIN payments p ON p.engagement_id = b.engagement_id
   WHERE p.status IN ('succeeded', 'partially_refunded') AND p.charge_type <> 'refund' AND p.currency = 'ILS'
     AND p.total_amount_minor - coalesce(p.refund_amount_minor, 0) > 0
     AND NOT EXISTS (SELECT 1 FROM platform_payments x WHERE x.setup_call_payment_id = p.id AND x.status = 'succeeded')
     AND NOT EXISTS (SELECT 1 FROM platform_payments x
                      WHERE x.tenant_id = p_tenant_id AND x.status = 'succeeded' AND x.live_price)
   ORDER BY p.paid_at DESC NULLS LAST LIMIT 1;
$$;
REVOKE ALL ON FUNCTION setup_call_credit_for(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION setup_call_credit_for(UUID) TO service_role;

CREATE OR REPLACE FUNCTION my_setup_call_credit()
RETURNS INT
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce((SELECT c.amount_agorot FROM setup_call_credit_for(private.my_admin_tenant()) c), 0);
$$;
REVOKE ALL ON FUNCTION my_setup_call_credit() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION my_setup_call_credit() TO authenticated;

-- ── Platform → Billing: founder places ───────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION platform_founder_offer()
RETURNS TABLE (monthly_agorot INT, places INT, used INT, free_call BOOLEAN)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM private.platform_owner_only();
  RETURN QUERY
  SELECT o.monthly_agorot, o.places,
         (SELECT count(*)::INT FROM platform_private_codes k WHERE private.founder_place_used(k)),
         EXISTS (SELECT 1 FROM platform_setup_calls WHERE current)
    FROM platform_private_offer o;
END;
$$;
REVOKE ALL ON FUNCTION platform_founder_offer() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION platform_founder_offer() TO authenticated;

CREATE OR REPLACE FUNCTION save_platform_founder_offer(p_monthly_agorot INT, p_places INT)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM private.platform_owner_only();
  INSERT INTO platform_private_offer AS o (monthly_agorot, places) VALUES (p_monthly_agorot, p_places)
  ON CONFLICT (singleton) DO UPDATE
    SET monthly_agorot = EXCLUDED.monthly_agorot, places = EXCLUDED.places, updated_at = now();
END;
$$;
REVOKE ALL ON FUNCTION save_platform_founder_offer(INT, INT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION save_platform_founder_offer(INT, INT) TO authenticated;

-- Every place given, newest first. studio: 'none', 'open' or 'paying'. call: 'none', 'booked',
-- 'done' or 'missed'.
CREATE OR REPLACE FUNCTION platform_founder_places()
RETURNS TABLE (id UUID, email TEXT, code TEXT, last_day DATE, invited_at TIMESTAMPTZ, running BOOLEAN,
               studio TEXT, studio_name TEXT, call TEXT, call_at TIMESTAMPTZ, free_call BOOLEAN)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM private.platform_owner_only();
  RETURN QUERY
  SELECT k.id, k.email, k.code, k.last_day, k.invited_at, private.founder_place_used(k),
         CASE WHEN c.tenant_id IS NULL THEN 'none' WHEN private.founder_paid(c.tenant_id) THEN 'paying' ELSE 'open' END,
         t.name,
         CASE WHEN b.no_show THEN 'missed' WHEN b.starts_at IS NULL THEN 'none' WHEN b.ends_at <= now() THEN 'done' ELSE 'booked' END,
         b.starts_at, k.coupon_id IS NOT NULL
    FROM platform_private_codes k
    LEFT JOIN platform_private_claims c ON c.code_id = k.id
    LEFT JOIN tenants t ON t.id = c.tenant_id
    LEFT JOIN LATERAL (
      SELECT * FROM private.setup_call_bookings(ARRAY[k.email]) x
       WHERE x.no_show OR x.status NOT IN ('cancelled', 'withdrawn', 'pending_payment')
       ORDER BY x.starts_at DESC LIMIT 1
    ) b ON true
   ORDER BY k.created_at DESC, k.email;
END;
$$;
REVOKE ALL ON FUNCTION platform_founder_places() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION platform_founder_places() TO authenticated;

-- Gives one address a place: its code (a running place for that address is kept as it is). Refused
-- when every place is in use, or the last day has passed.
CREATE OR REPLACE FUNCTION add_platform_founder_place(p_email TEXT, p_code TEXT, p_last_day DATE)
RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_email TEXT := lower(btrim(coalesce(p_email, '')));
  v_today DATE := (now() AT TIME ZONE 'Asia/Jerusalem')::DATE;
  v_offer platform_private_offer%ROWTYPE;
  k       platform_private_codes%ROWTYPE;
BEGIN
  PERFORM private.platform_owner_only();
  PERFORM pg_advisory_xact_lock(hashtext('platform_private_offer'));
  SELECT * INTO v_offer FROM platform_private_offer;
  IF NOT FOUND THEN RAISE EXCEPTION 'founder_offer_not_set' USING ERRCODE = 'P0001'; END IF;
  IF p_last_day IS NULL OR p_last_day < v_today THEN RAISE EXCEPTION 'founder_last_day_passed' USING ERRCODE = 'P0001'; END IF;
  SELECT * INTO k FROM platform_private_codes WHERE email = v_email AND ended_at IS NULL;
  IF k.id IS NOT NULL THEN
    IF private.founder_place_used(k) THEN RETURN k.id; END IF;
    UPDATE platform_private_codes SET ended_at = now() WHERE id = k.id;
  END IF;
  IF (SELECT count(*) FROM platform_private_codes x WHERE private.founder_place_used(x)) >= v_offer.places THEN
    RAISE EXCEPTION 'founder_no_places' USING ERRCODE = 'P0001';
  END IF;
  INSERT INTO platform_private_codes (code, email, monthly_agorot, last_day)
  VALUES (upper(btrim(p_code)), v_email, v_offer.monthly_agorot, p_last_day) RETURNING * INTO k;
  PERFORM private.sync_founder_coupons();
  RETURN k.id;
END;
$$;
REVOKE ALL ON FUNCTION add_platform_founder_place(TEXT, TEXT, DATE) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION add_platform_founder_place(TEXT, TEXT, DATE) TO authenticated;

-- "End it": the code stops, its free call stops, and the place is free again. A studio that already
-- paid with it keeps its price.
CREATE OR REPLACE FUNCTION end_platform_founder_place(p_id UUID)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM private.platform_owner_only();
  PERFORM pg_advisory_xact_lock(hashtext('platform_private_offer'));
  UPDATE platform_private_codes SET ended_at = now() WHERE id = p_id AND ended_at IS NULL;
  PERFORM private.sync_founder_coupons();
END;
$$;
REVOKE ALL ON FUNCTION end_platform_founder_place(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION end_platform_founder_place(UUID) TO authenticated;

-- Who agreed to a studio's marketing emails at this address: the person or lead whose latest answer
-- is yes, or nothing when the newest answer for the address (from anyone with it) is no.
CREATE OR REPLACE FUNCTION marketing_optin_by_email(p_tenant_id UUID, p_email TEXT)
RETURNS TABLE (person_id UUID, lead_id UUID)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT latest.person_id, latest.lead_id
    FROM (
      SELECT cr.person_id, cr.lead_id, cr.granted
        FROM consent_records cr
        LEFT JOIN people p ON p.id = cr.person_id
        LEFT JOIN leads l ON l.id = cr.lead_id
       WHERE cr.tenant_id = p_tenant_id AND cr.kind = 'marketing_email'
         AND lower(btrim(coalesce(p.email, l.email))) = lower(btrim(p_email))
       ORDER BY cr.created_at DESC, cr.id DESC LIMIT 1
    ) latest
   WHERE latest.granted;
$$;
REVOKE ALL ON FUNCTION marketing_optin_by_email(UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION marketing_optin_by_email(UUID, TEXT) TO service_role;

-- The emailed set-up offer skips studios that paid with a private code (they were already offered
-- a call of their own). Otherwise exactly as in 20261224215010.
CREATE OR REPLACE FUNCTION assign_setup_offers(
  p_places       INT,
  p_days         INT,
  p_price_agorot INT,
  p_setup_fee    INT,
  p_part_price   INT,
  -- One session a week (owner, 23 Dec 2026): with a gap, at most one new place at a time, only
  -- when no offer waits for an answer and none was paid for in the last p_gap_days days.
  -- NULL: no gap.
  p_gap_days     INT DEFAULT NULL
)
RETURNS SETOF platform_setup_offers
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_taken INT;
  v_free  INT;
BEGIN
  IF NOT is_service_role() THEN
    RAISE EXCEPTION 'assign_setup_offers: service_role only' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF p_places IS NULL OR p_places < 0 OR p_days IS NULL OR p_days < 1 THEN
    RAISE EXCEPTION 'p_places and p_days are required';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('assign_setup_offers'));

  UPDATE platform_setup_offers
     SET status = 'expired', updated_at = now()
   WHERE status IN ('open', 'accepted') AND expires_at IS NOT NULL AND expires_at <= now();

  SELECT count(*) INTO v_taken FROM platform_setup_offers WHERE status IN ('open', 'accepted', 'paid');
  v_free := greatest(p_places - v_taken, 0);
  IF p_gap_days IS NOT NULL THEN
    IF EXISTS (
      SELECT 1 FROM platform_setup_offers
       WHERE status IN ('open', 'accepted')
          OR (status = 'paid' AND coalesce(paid_at, offered_at) > now() - make_interval(days => p_gap_days))
    ) THEN
      RETURN;
    END IF;
    v_free := least(v_free, 1);
  END IF;
  IF v_free = 0 THEN
    RETURN;
  END IF;

  RETURN QUERY
  WITH first_real AS (
    SELECT DISTINCT ON (p.tenant_id) p.tenant_id, p.id,
           greatest(coalesce(p.setup_agorot, 0), coalesce((
             SELECT max(sp.amount_agorot) FROM platform_setup_purchases sp
              WHERE sp.tenant_id = p.tenant_id AND sp.status = 'succeeded' AND sp.live_price
           ), 0)) AS setup_agorot,
           coalesce(p.help_agorot, 0) + coalesce((
             SELECT sum(hp.amount_agorot) FROM platform_help_purchases hp
              WHERE hp.tenant_id = p.tenant_id AND hp.status = 'succeeded' AND hp.live_price
           ), 0) AS help_agorot,
           (SELECT s.help_parts[1] FROM studio_subscriptions s WHERE s.tenant_id = p.tenant_id) AS first_part,
           p.updated_at
      FROM platform_payments p
      JOIN tenants t ON t.id = p.tenant_id
     WHERE p.status = 'succeeded'
       AND p.live_price
       AND t.signup_source = 'self_serve'
       AND NOT EXISTS (SELECT 1 FROM platform_setup_offers o WHERE o.tenant_id = p.tenant_id)
       AND NOT private.founder_paid(p.tenant_id)
     ORDER BY p.tenant_id, p.updated_at, p.id
  ), next_up AS (
    SELECT f.*,
           CASE
             -- Full set-up paid, or reached through all the parts (they add up to the fee).
             WHEN f.setup_agorot >= p_setup_fee OR f.setup_agorot + f.help_agorot >= p_setup_fee THEN 'full'
             WHEN p_part_price IS NOT NULL AND f.help_agorot >= p_part_price AND f.first_part IS NOT NULL THEN 'part'
             ELSE 'none'
           END AS paid_for
      FROM first_real f ORDER BY f.updated_at, f.id LIMIT v_free
  ), created AS (
  INSERT INTO platform_setup_offers AS o (
    tenant_id, kind, status, first_payment_id, price_agorot, expires_at, refund_agorot, chosen_part
  )
  SELECT n.tenant_id,
         CASE WHEN n.paid_for = 'none' THEN 'offer' ELSE 'refund' END,
         CASE WHEN n.paid_for = 'none' THEN 'open' ELSE 'paid' END,
         n.id,
         p_price_agorot,
         CASE WHEN n.paid_for = 'none' THEN now() + make_interval(days => p_days) END,
         CASE n.paid_for
           WHEN 'full' THEN least(n.setup_agorot + n.help_agorot, greatest(n.setup_agorot, p_setup_fee)) - p_price_agorot
           WHEN 'part' THEN p_part_price - p_price_agorot
         END,
         CASE WHEN n.paid_for = 'part' THEN n.first_part END
    FROM next_up n
  ON CONFLICT (tenant_id) DO NOTHING
  RETURNING o.*
  )
  SELECT * FROM created;
END;
$$;
REVOKE ALL ON FUNCTION assign_setup_offers(INT, INT, INT, INT, INT, INT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION assign_setup_offers(INT, INT, INT, INT, INT, INT) TO service_role;
