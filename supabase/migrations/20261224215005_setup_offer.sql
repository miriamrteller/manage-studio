-- The set-up offer (owner, 23 Dec 2026). The first 3 studios whose first REAL plan payment goes
-- through (not a ₪1 test, not one of the studios OpalSwift set up itself) are emailed an offer
-- of set-up for ₪99, open for 7 days. A declined or expired place passes to the next paying
-- studio, in order of first real payment (studios that paid earlier without an offer included).
-- Never more than 3 offers open or taken at once. A studio that already paid the full ₪390
-- set-up with its plan gets the difference back instead of an offer. The price, places and days
-- live in packages/shared/src/platformPlan.ts and are passed in by the daily run.

-- A real payment: prices were live and it was more than the ₪1 test amount (set by the code).
ALTER TABLE platform_payments
  ADD COLUMN IF NOT EXISTS live_price BOOLEAN NOT NULL DEFAULT false;
COMMENT ON COLUMN platform_payments.live_price IS
  'True for a real plan payment (prices live, more than the ₪1 test). Only these count for the set-up offer.';

CREATE TABLE IF NOT EXISTS platform_setup_offers (
  id                     UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id              UUID NOT NULL UNIQUE REFERENCES tenants(id) ON DELETE CASCADE,
  -- offer: emailed an offer to buy set-up at the offer price.
  -- refund: already paid the full set-up fee with its plan; the difference is refunded.
  kind                   TEXT NOT NULL CHECK (kind IN ('offer', 'refund')),
  status                 TEXT NOT NULL CHECK (status IN ('open', 'accepted', 'paid', 'declined', 'expired')),
  -- The studio's first real plan payment, which gave it its place.
  first_payment_id       UUID REFERENCES platform_payments(id) ON DELETE SET NULL,
  price_agorot           INT NOT NULL CHECK (price_agorot >= 0),
  offered_at             TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at             TIMESTAMPTZ,
  accepted_at            TIMESTAMPTZ,
  answered_at            TIMESTAMPTZ,
  -- "Did you manage on your own?" when declining: optional.
  managed_alone          BOOLEAN,
  email_sent_at          TIMESTAMPTZ,
  -- The ₪99 charge on the studio's saved card.
  charge_status          TEXT NOT NULL DEFAULT 'none' CHECK (charge_status IN ('none', 'pending', 'succeeded', 'failed')),
  charge_amount_agorot   INT,
  takbull_order_ref      TEXT,
  charge_error           TEXT,
  paid_at                TIMESTAMPTZ,
  -- kind = refund: the difference back on the plan payment's transaction.
  refund_agorot          INT,
  refund_status          TEXT NOT NULL DEFAULT 'none' CHECK (refund_status IN ('none', 'refunded', 'failed')),
  refund_attempts        INT NOT NULL DEFAULT 0,
  refund_error           TEXT,
  refunded_at            TIMESTAMPTZ,
  created_at             TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at             TIMESTAMPTZ NOT NULL DEFAULT now()
);
COMMENT ON TABLE platform_setup_offers IS
  'The set-up offer for the first paying studios: one row per studio that was given a place. Platform-only.';
CREATE INDEX IF NOT EXISTS platform_setup_offers_status ON platform_setup_offers (status);
ALTER TABLE platform_setup_offers ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON platform_setup_offers FROM PUBLIC, anon, authenticated;
GRANT ALL ON platform_setup_offers TO service_role;

-- Set-up bought later (owner, 23 Dec 2026: "every option available on onboarding also
-- available later"): a studio whose plan payment went through can add set-up from Your OpalSwift
-- plan, charged on its saved card. One row per try; at most one paid.
CREATE TABLE IF NOT EXISTS platform_setup_purchases (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id         UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  amount_agorot     INT NOT NULL CHECK (amount_agorot > 0),
  live_price        BOOLEAN NOT NULL DEFAULT false,
  status            TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'succeeded', 'failed')),
  takbull_order_ref TEXT,
  error_message     TEXT,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);
COMMENT ON TABLE platform_setup_purchases IS
  'Set-up bought after the first plan payment, on the saved card. Order reference sp_<id>. Platform-only.';
-- Never two set-ups, and never two charges waiting at once.
CREATE UNIQUE INDEX IF NOT EXISTS uq_platform_setup_purchases_one
  ON platform_setup_purchases (tenant_id) WHERE status IN ('pending', 'succeeded');
ALTER TABLE platform_setup_purchases ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON platform_setup_purchases FROM PUBLIC, anon, authenticated;
GRANT ALL ON platform_setup_purchases TO service_role;

-- Gives free places to the next paying studios, race-safe (one run at a time). Ends offers whose
-- time ran out first. Returns only the rows it created, for the caller to email or refund.
CREATE OR REPLACE FUNCTION assign_setup_offers(
  p_places       INT,
  p_days         INT,
  p_price_agorot INT,
  p_setup_fee    INT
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
           p.updated_at
      FROM platform_payments p
      JOIN tenants t ON t.id = p.tenant_id
     WHERE p.status = 'succeeded'
       AND p.live_price
       AND t.signup_source = 'self_serve'
       AND NOT EXISTS (SELECT 1 FROM platform_setup_offers o WHERE o.tenant_id = p.tenant_id)
     ORDER BY p.tenant_id, p.updated_at, p.id
  ), next_up AS (
    SELECT * FROM first_real ORDER BY updated_at, id LIMIT v_free
  ), created AS (
  INSERT INTO platform_setup_offers AS o (
    tenant_id, kind, status, first_payment_id, price_agorot, expires_at, refund_agorot
  )
  SELECT n.tenant_id,
         CASE WHEN coalesce(n.setup_agorot, 0) >= p_setup_fee THEN 'refund' ELSE 'offer' END,
         CASE WHEN coalesce(n.setup_agorot, 0) >= p_setup_fee THEN 'paid' ELSE 'open' END,
         n.id,
         p_price_agorot,
         CASE WHEN coalesce(n.setup_agorot, 0) >= p_setup_fee THEN NULL ELSE now() + make_interval(days => p_days) END,
         CASE WHEN coalesce(n.setup_agorot, 0) >= p_setup_fee THEN n.setup_agorot - p_price_agorot END
    FROM next_up n
  ON CONFLICT (tenant_id) DO NOTHING
  RETURNING o.*
  )
  SELECT * FROM created;
END;
$$;
REVOKE ALL ON FUNCTION assign_setup_offers(INT, INT, INT, INT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION assign_setup_offers(INT, INT, INT, INT) TO service_role;

-- The admin's own offer, for the offer page. Nothing when the studio has none.
CREATE OR REPLACE FUNCTION my_setup_offer()
RETURNS TABLE (
  kind          TEXT,
  status        TEXT,
  price_agorot  INT,
  expires_at    TIMESTAMPTZ,
  charge_status TEXT,
  refund_agorot INT,
  card_last4    TEXT
)
LANGUAGE plpgsql
STABLE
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
  RETURN QUERY
  SELECT o.kind, o.status, o.price_agorot, o.expires_at, o.charge_status, o.refund_agorot, s.card_last4
    FROM platform_setup_offers o
    LEFT JOIN studio_subscriptions s ON s.tenant_id = o.tenant_id
   WHERE o.tenant_id = v_tenant;
END;
$$;
REVOKE ALL ON FUNCTION my_setup_offer() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION my_setup_offer() TO authenticated;
