-- Private offer codes (owner, 28 Dec 2026): a lower monthly price for the first months, or a
-- lower price for year 1 paid at once, and a lower set-up call, for people the platform owner gives a code or link to. Never on the website.
-- The prices, the number of places and the last day are data the owner sets in Platform → Billing
-- (never in code). The price itself is charged and ended by the joining price's own machinery
-- (platform_payments.joining_price_agorot → studio_subscriptions.joining_price_until).

CREATE TABLE IF NOT EXISTS platform_private_offer (
  singleton      BOOLEAN PRIMARY KEY DEFAULT true CHECK (singleton),
  monthly_agorot INT  NOT NULL CHECK (monthly_agorot > 100),
  yearly_agorot  INT  CHECK (yearly_agorot IS NULL OR yearly_agorot > 100),
  setup_agorot   INT  CHECK (setup_agorot IS NULL OR setup_agorot > 0),
  places         INT  NOT NULL CHECK (places >= 0),
  last_day       DATE NOT NULL,
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
COMMENT ON TABLE platform_private_offer IS
  'The private offer all codes give now. yearly_agorot NULL = monthly only. setup_agorot NULL = no set-up call. Changing it never changes a studio that already used a code. Platform-only.';

CREATE TABLE IF NOT EXISTS platform_private_codes (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code       TEXT NOT NULL UNIQUE CHECK (code ~ '^[A-Z0-9]+(-[A-Z0-9]+)*$' AND length(code) BETWEEN 6 AND 40),
  label      TEXT NOT NULL CHECK (length(trim(label)) BETWEEN 1 AND 80),
  active     BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
COMMENT ON TABLE platform_private_codes IS 'One code per group, so the owner sees which group brings studios. Platform-only.';

CREATE TABLE IF NOT EXISTS platform_private_claims (
  tenant_id      UUID PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
  code_id        UUID NOT NULL REFERENCES platform_private_codes(id),
  monthly_agorot INT  NOT NULL CHECK (monthly_agorot > 100),
  yearly_agorot  INT  CHECK (yearly_agorot IS NULL OR yearly_agorot > 100),
  setup_agorot   INT  CHECK (setup_agorot IS NULL OR setup_agorot > 0),
  held_until     TIMESTAMPTZ NOT NULL,
  claimed_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
COMMENT ON TABLE platform_private_claims IS
  'A studio that used a private code, with the prices it was shown. Its place is held until held_until, and for good once it pays with it. Platform-only.';
CREATE INDEX IF NOT EXISTS platform_private_claims_code ON platform_private_claims (code_id);

ALTER TABLE platform_payments ADD COLUMN IF NOT EXISTS private_offer BOOLEAN NOT NULL DEFAULT false;
COMMENT ON COLUMN platform_payments.private_offer IS 'This first payment was taken at a private offer''s prices (platform_private_claims).';

ALTER TABLE platform_private_offer  ENABLE ROW LEVEL SECURITY;
ALTER TABLE platform_private_codes  ENABLE ROW LEVEL SECURITY;
ALTER TABLE platform_private_claims ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON platform_private_offer, platform_private_codes, platform_private_claims FROM PUBLIC, anon, authenticated;
GRANT ALL ON platform_private_offer, platform_private_codes, platform_private_claims TO service_role;

-- Whether a studio has paid with the private offer: it keeps its place for good.
CREATE OR REPLACE FUNCTION private_offer_paid(p_tenant_id UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM platform_payments p
                  WHERE p.tenant_id = p_tenant_id AND p.private_offer AND p.status = 'succeeded');
$$;
REVOKE ALL ON FUNCTION private_offer_paid(UUID) FROM PUBLIC, anon, authenticated;

-- Whether a new studio can use a code now: offer still running, and a place free. A place is
-- taken by a studio that paid, or one whose hold hasn't run out (so nobody loses the price they
-- were shown because others paid first).
CREATE OR REPLACE FUNCTION private_offer_open()
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM platform_private_offer o
     WHERE (now() AT TIME ZONE 'Asia/Jerusalem')::DATE <= o.last_day
       AND (SELECT count(*) FROM platform_private_claims c
             WHERE c.held_until > now() OR private_offer_paid(c.tenant_id)) < o.places
  );
$$;
REVOKE ALL ON FUNCTION private_offer_open() FROM PUBLIC, anon, authenticated;

-- Sign-up page, before there is an account: the prices a code gives. Nothing for an unknown,
-- switched-off or ended code; never says how many places there are.
CREATE OR REPLACE FUNCTION private_offer_by_code(p_code TEXT)
RETURNS TABLE (monthly_agorot INT, yearly_agorot INT, setup_agorot INT)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT o.monthly_agorot, o.yearly_agorot, o.setup_agorot
    FROM platform_private_offer o
    JOIN platform_private_codes c ON c.code = upper(trim(p_code)) AND c.active
   WHERE private_offer_open();
$$;
REVOKE ALL ON FUNCTION private_offer_by_code(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private_offer_by_code(TEXT) TO anon, authenticated;

-- The private prices a studio pays if it chooses a plan now: it used a code, its place is still
-- held, and it never had a paid plan. The plan page and the "Pay" handler both read this.
CREATE OR REPLACE FUNCTION private_offer_for_studio(p_tenant_id UUID)
RETURNS TABLE (monthly_agorot INT, yearly_agorot INT, setup_agorot INT)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT c.monthly_agorot, c.yearly_agorot, c.setup_agorot
    FROM platform_private_claims c
   WHERE c.tenant_id = p_tenant_id AND c.held_until > now()
     AND NOT EXISTS (SELECT 1 FROM platform_payments p
                      WHERE p.tenant_id = p_tenant_id AND p.status = 'succeeded' AND p.live_price);
$$;
REVOKE ALL ON FUNCTION private_offer_for_studio(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private_offer_for_studio(UUID) TO service_role;

-- Uses a code for a studio: 'ok', 'unknown_code', 'ended' or 'not_new' (it already had a paid
-- plan, or has a price of its own). One at a time, so the places can't be overrun.
CREATE OR REPLACE FUNCTION claim_private_offer_for(p_tenant_id UUID, p_code TEXT)
RETURNS TEXT
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_code UUID;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('platform_private_offer'));
  IF EXISTS (SELECT 1 FROM private_offer_for_studio(p_tenant_id)) THEN RETURN 'ok'; END IF;
  SELECT id INTO v_code FROM platform_private_codes WHERE code = upper(trim(p_code)) AND active;
  IF v_code IS NULL THEN RETURN 'unknown_code'; END IF;
  IF EXISTS (SELECT 1 FROM platform_payments WHERE tenant_id = p_tenant_id AND status = 'succeeded' AND live_price)
     OR EXISTS (SELECT 1 FROM studio_subscriptions WHERE tenant_id = p_tenant_id AND monthly_amount_agorot > 0) THEN
    RETURN 'not_new';
  END IF;
  IF NOT private_offer_open() THEN RETURN 'ended'; END IF;
  -- Held through the free trial and the days its pages stay open after it; at least 3 days.
  INSERT INTO platform_private_claims AS c (tenant_id, code_id, monthly_agorot, yearly_agorot, setup_agorot, held_until)
  SELECT t.id, v_code, o.monthly_agorot, o.yearly_agorot, o.setup_agorot,
         greatest(coalesce(t.bookings_close_at, t.trial_ends_at, now()), now() + interval '3 days')
    FROM tenants t, platform_private_offer o
   WHERE t.id = p_tenant_id
  ON CONFLICT (tenant_id) DO UPDATE
    SET code_id = EXCLUDED.code_id, monthly_agorot = EXCLUDED.monthly_agorot, yearly_agorot = EXCLUDED.yearly_agorot,
        setup_agorot = EXCLUDED.setup_agorot, held_until = EXCLUDED.held_until, claimed_at = now();
  RETURN 'ok';
END;
$$;
REVOKE ALL ON FUNCTION claim_private_offer_for(UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION claim_private_offer_for(UUID, TEXT) TO service_role;

-- "I have a code" on the studio's own plan page.
CREATE OR REPLACE FUNCTION claim_private_offer(p_code TEXT)
RETURNS TEXT
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_tenant UUID := get_my_tenant_id();
BEGIN
  IF v_tenant IS NULL OR NOT EXISTS (
    SELECT 1 FROM user_profiles WHERE id = auth.uid() AND tenant_id = v_tenant AND 'tenant_admin' = ANY(role)
  ) THEN
    RAISE EXCEPTION 'tenant_admin role required' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN claim_private_offer_for(v_tenant, p_code);
END;
$$;
REVOKE ALL ON FUNCTION claim_private_offer(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION claim_private_offer(TEXT) TO authenticated;

CREATE OR REPLACE FUNCTION my_private_offer()
RETURNS TABLE (monthly_agorot INT, yearly_agorot INT, setup_agorot INT)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_tenant UUID := get_my_tenant_id();
BEGIN
  IF v_tenant IS NULL OR NOT EXISTS (
    SELECT 1 FROM user_profiles WHERE id = auth.uid() AND tenant_id = v_tenant AND 'tenant_admin' = ANY(role)
  ) THEN
    RAISE EXCEPTION 'tenant_admin role required' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN QUERY SELECT o.monthly_agorot, o.yearly_agorot, o.setup_agorot FROM private_offer_for_studio(v_tenant) o;
END;
$$;
REVOKE ALL ON FUNCTION my_private_offer() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION my_private_offer() TO authenticated;

-- Platform → Billing: the offer, and every code with how many studios joined and paid with it.
CREATE OR REPLACE FUNCTION platform_private_offer_status()
RETURNS TABLE (monthly_agorot INT, yearly_agorot INT, setup_agorot INT, places INT, last_day DATE, taken INT)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT coalesce(is_super_admin(), false) THEN
    RAISE EXCEPTION 'platform owner only' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN QUERY
  SELECT o.monthly_agorot, o.yearly_agorot, o.setup_agorot, o.places, o.last_day,
         (SELECT count(*)::INT FROM platform_private_claims c WHERE c.held_until > now() OR private_offer_paid(c.tenant_id))
    FROM platform_private_offer o;
END;
$$;
REVOKE ALL ON FUNCTION platform_private_offer_status() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION platform_private_offer_status() TO authenticated;

CREATE OR REPLACE FUNCTION platform_private_code_list()
RETURNS TABLE (id UUID, code TEXT, label TEXT, active BOOLEAN, joined INT, paid INT)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT coalesce(is_super_admin(), false) THEN
    RAISE EXCEPTION 'platform owner only' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN QUERY
  SELECT k.id, k.code, k.label, k.active,
         (SELECT count(*)::INT FROM platform_private_claims c WHERE c.code_id = k.id),
         (SELECT count(*)::INT FROM platform_private_claims c WHERE c.code_id = k.id AND private_offer_paid(c.tenant_id))
    FROM platform_private_codes k ORDER BY k.created_at;
END;
$$;
REVOKE ALL ON FUNCTION platform_private_code_list() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION platform_private_code_list() TO authenticated;

CREATE OR REPLACE FUNCTION save_platform_private_offer(p_monthly_agorot INT, p_yearly_agorot INT, p_setup_agorot INT, p_places INT, p_last_day DATE)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT coalesce(is_super_admin(), false) THEN
    RAISE EXCEPTION 'platform owner only' USING ERRCODE = 'insufficient_privilege';
  END IF;
  INSERT INTO platform_private_offer AS o (monthly_agorot, yearly_agorot, setup_agorot, places, last_day)
  VALUES (p_monthly_agorot, p_yearly_agorot, p_setup_agorot, p_places, p_last_day)
  ON CONFLICT (singleton) DO UPDATE
    SET monthly_agorot = EXCLUDED.monthly_agorot, yearly_agorot = EXCLUDED.yearly_agorot, setup_agorot = EXCLUDED.setup_agorot,
        places = EXCLUDED.places, last_day = EXCLUDED.last_day, updated_at = now();
END;
$$;
REVOKE ALL ON FUNCTION save_platform_private_offer(INT, INT, INT, INT, DATE) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION save_platform_private_offer(INT, INT, INT, INT, DATE) TO authenticated;

CREATE OR REPLACE FUNCTION add_platform_private_code(p_code TEXT, p_label TEXT)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT coalesce(is_super_admin(), false) THEN
    RAISE EXCEPTION 'platform owner only' USING ERRCODE = 'insufficient_privilege';
  END IF;
  INSERT INTO platform_private_codes (code, label) VALUES (upper(trim(p_code)), trim(p_label));
END;
$$;
REVOKE ALL ON FUNCTION add_platform_private_code(TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION add_platform_private_code(TEXT, TEXT) TO authenticated;

CREATE OR REPLACE FUNCTION set_platform_private_code_active(p_id UUID, p_active BOOLEAN)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT coalesce(is_super_admin(), false) THEN
    RAISE EXCEPTION 'platform owner only' USING ERRCODE = 'insufficient_privilege';
  END IF;
  UPDATE platform_private_codes SET active = p_active WHERE id = p_id;
END;
$$;
REVOKE ALL ON FUNCTION set_platform_private_code_active(UUID, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION set_platform_private_code_active(UUID, BOOLEAN) TO authenticated;

-- The emailed set-up offer skips studios that paid with a private code (they were already offered
-- the call at their own price). Otherwise exactly as in 20261224215010.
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
       AND NOT private_offer_paid(p.tenant_id)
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
