-- Help with one part (owner, 23 Dec 2026): instead of the full set-up, a studio can buy a
-- 30-minute video session on one part of getting started (card payments, moving data in, what
-- you offer and prices), each part once. Paid with the plan payment, or later on the saved card
-- from Your OpalSwift plan. Kept apart from set-up, so the set-up offer and its refunds never
-- count a part as a paid set-up.

-- What the plan payment included: the parts and their share of the amount.
ALTER TABLE platform_payments
  ADD COLUMN IF NOT EXISTS help_parts TEXT[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS help_agorot INT NOT NULL DEFAULT 0 CHECK (help_agorot >= 0);
ALTER TABLE platform_payments DROP CONSTRAINT IF EXISTS platform_payments_help_parts_check;
ALTER TABLE platform_payments ADD CONSTRAINT platform_payments_help_parts_check
  CHECK (help_parts <@ ARRAY['cards', 'data', 'offer']::TEXT[]);
COMMENT ON COLUMN platform_payments.help_parts IS
  'Help parts paid with this plan payment (cards, data, offer). Their share is help_agorot.';

-- The parts the studio has paid for, so far.
ALTER TABLE studio_subscriptions
  ADD COLUMN IF NOT EXISTS help_parts TEXT[] NOT NULL DEFAULT '{}';
ALTER TABLE studio_subscriptions DROP CONSTRAINT IF EXISTS studio_subscriptions_help_parts_check;
ALTER TABLE studio_subscriptions ADD CONSTRAINT studio_subscriptions_help_parts_check
  CHECK (help_parts <@ ARRAY['cards', 'data', 'offer']::TEXT[]);

-- Help parts bought later, on the saved card. Order reference hp_<id>.
CREATE TABLE IF NOT EXISTS platform_help_purchases (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id         UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  parts             TEXT[] NOT NULL CHECK (cardinality(parts) > 0 AND parts <@ ARRAY['cards', 'data', 'offer']::TEXT[]),
  amount_agorot     INT NOT NULL CHECK (amount_agorot > 0),
  live_price        BOOLEAN NOT NULL DEFAULT false,
  status            TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'succeeded', 'failed')),
  takbull_order_ref TEXT,
  error_message     TEXT,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);
COMMENT ON TABLE platform_help_purchases IS
  'Help parts bought after the first plan payment, on the saved card. Order reference hp_<id>. Platform-only.';
-- Never two charges waiting at once.
CREATE UNIQUE INDEX IF NOT EXISTS uq_platform_help_purchases_pending
  ON platform_help_purchases (tenant_id) WHERE status = 'pending';
ALTER TABLE platform_help_purchases ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON platform_help_purchases FROM PUBLIC, anon, authenticated;
GRANT ALL ON platform_help_purchases TO service_role;

-- What the studio has paid for help so far, in agorot: the one place the ₪390 limit reads it
-- (helpPartsChargeAgorot / setupChargeAgorot in packages/shared/src/platformPlan.ts take it).
-- Succeeded payments only; failed and waiting ones never count.
CREATE OR REPLACE FUNCTION studio_help_paid_agorot(p_tenant_id UUID)
RETURNS INT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT (
    coalesce((SELECT sum(help_agorot) FROM platform_payments
               WHERE tenant_id = p_tenant_id AND status = 'succeeded'), 0)
  + coalesce((SELECT sum(amount_agorot) FROM platform_help_purchases
               WHERE tenant_id = p_tenant_id AND status = 'succeeded'), 0)
  )::INT;
$$;
REVOKE ALL ON FUNCTION studio_help_paid_agorot(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION studio_help_paid_agorot(UUID) TO service_role;

-- The admin's own plan now also says which help parts are paid for, and what they cost so far.
DROP FUNCTION IF EXISTS my_studio_subscription();
CREATE OR REPLACE FUNCTION my_studio_subscription()
RETURNS TABLE (
  sub_status           TEXT,
  trial_ends_at        TIMESTAMPTZ,
  founder              BOOLEAN,
  free_until           DATE,
  card_last4           TEXT,
  card_expiry          TEXT,
  card_saved_at        TIMESTAMPTZ,
  next_charge_on       DATE,
  failed_attempts      INT,
  last_payment_status  TEXT,
  last_payment_at      TIMESTAMPTZ,
  last_payment_agorot  INT,
  billing_interval     TEXT,
  setup_included       BOOLEAN,
  cancel_at_period_end BOOLEAN,
  paid_through         DATE,
  monthly_amount_agorot INT,
  has_subscription     BOOLEAN,
  pending_interval     TEXT,
  help_parts           TEXT[],
  help_paid_agorot     INT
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
  SELECT t.sub_status, t.trial_ends_at, coalesce(s.founder, false), s.free_until,
         s.card_last4, s.card_expiry, s.card_saved_at, s.next_charge_on, coalesce(s.failed_attempts, 0),
         p.status, p.updated_at, p.amount_agorot,
         s.billing_interval, coalesce(s.setup_included, false), coalesce(s.cancel_at_period_end, false),
         s.paid_through, s.monthly_amount_agorot, (s.tenant_id IS NOT NULL), s.pending_interval,
         coalesce(s.help_parts, '{}'::TEXT[]), studio_help_paid_agorot(t.id)
  FROM tenants t
  LEFT JOIN studio_subscriptions s ON s.tenant_id = t.id
  LEFT JOIN LATERAL (
    SELECT pp.status, pp.updated_at, pp.amount_agorot FROM platform_payments pp
    WHERE pp.tenant_id = t.id ORDER BY pp.created_at DESC, pp.period_month DESC, pp.attempt DESC LIMIT 1
  ) p ON true
  WHERE t.id = v_tenant;
END;
$$;
REVOKE ALL ON FUNCTION my_studio_subscription() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION my_studio_subscription() TO authenticated;

-- Adds paid parts to the studio's list (service role only: the payment handlers call it).
CREATE OR REPLACE FUNCTION add_studio_help_parts(p_tenant_id UUID, p_parts TEXT[])
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT is_service_role() THEN
    RAISE EXCEPTION 'add_studio_help_parts: service_role only' USING ERRCODE = 'insufficient_privilege';
  END IF;
  UPDATE studio_subscriptions
     SET help_parts = ARRAY(
           SELECT DISTINCT x FROM unnest(help_parts || coalesce(p_parts, '{}'::TEXT[])) AS x ORDER BY x
         ),
         -- All three parts include everything the full set-up does (owner, 23 Dec 2026).
         setup_included = setup_included OR (help_parts || coalesce(p_parts, '{}'::TEXT[])) @> ARRAY['cards', 'data', 'offer']::TEXT[],
         updated_at = now()
   WHERE tenant_id = p_tenant_id;
END;
$$;
REVOKE ALL ON FUNCTION add_studio_help_parts(UUID, TEXT[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION add_studio_help_parts(UUID, TEXT[]) TO service_role;
