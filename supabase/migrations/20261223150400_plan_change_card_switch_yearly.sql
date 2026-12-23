-- OpalSwift plan, follow-ups from the approved plan (23 Dec 2026):
--   * Switch Monthly to Yearly (or back) from the next payment: studio_subscriptions.pending_interval.
--   * Change card: the new card pays a ₪1 check on a payment page and the ₪1 is refunded at
--     once (coordinator, 23 Dec 2026). The old card stays in use until the new one is saved.
--     A refund that fails is retried by the daily run and OpalSwift is alerted.

ALTER TABLE studio_subscriptions
  ADD COLUMN IF NOT EXISTS pending_interval TEXT CHECK (pending_interval IS NULL OR pending_interval IN ('month', 'year'));
COMMENT ON COLUMN studio_subscriptions.pending_interval IS
  'month or year: the plan switches to this at the next payment. NULL = no switch.';

CREATE TABLE IF NOT EXISTS platform_card_checks (
  id                     UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id              UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  amount_agorot          INT NOT NULL CHECK (amount_agorot > 0),
  status                 TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'succeeded', 'failed')),
  takbull_order_ref      TEXT,
  takbull_transaction_id TEXT,
  refund_status          TEXT NOT NULL DEFAULT 'none' CHECK (refund_status IN ('none', 'refunded', 'failed')),
  refund_attempts        INT NOT NULL DEFAULT 0,
  refund_error           TEXT,
  refunded_at            TIMESTAMPTZ,
  created_at             TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at             TIMESTAMPTZ NOT NULL DEFAULT now()
);
COMMENT ON TABLE platform_card_checks IS
  'Change card: a ₪1 charge that saves the new card, refunded at once. Order reference pc_<id>.';
CREATE INDEX IF NOT EXISTS platform_card_checks_tenant ON platform_card_checks (tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS platform_card_checks_refund_due ON platform_card_checks (refund_status) WHERE status = 'succeeded' AND refund_status <> 'refunded';
ALTER TABLE platform_card_checks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON platform_card_checks FROM PUBLIC, anon, authenticated;
GRANT ALL ON platform_card_checks TO service_role;

-- A new card from Change card keeps the plan's dates and a cancellation as they are.
CREATE OR REPLACE FUNCTION save_studio_card_token(
  p_tenant_id        UUID,
  p_token            TEXT,
  p_last4            TEXT,
  p_expiry           TEXT,
  p_next_charge_on   DATE,
  p_billing_interval TEXT DEFAULT NULL,
  p_setup_included   BOOLEAN DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
BEGIN
  IF NOT is_service_role() THEN
    RAISE EXCEPTION 'save_studio_card_token: service_role only' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF p_token IS NULL OR btrim(p_token) = '' THEN
    RAISE EXCEPTION 'p_token is required';
  END IF;
  IF p_billing_interval IS NOT NULL AND p_billing_interval NOT IN ('month', 'year') THEN
    RAISE EXCEPTION 'p_billing_interval must be month or year';
  END IF;
  INSERT INTO studio_subscriptions AS s (
    tenant_id, card_token_enc, card_last4, card_expiry, card_saved_at, next_charge_on, paid_through,
    billing_interval, setup_included, cancel_at_period_end, failed_attempts, last_failed_at, updated_at
  ) VALUES (
    p_tenant_id,
    pgp_sym_encrypt(btrim(p_token), get_app_encryption_key()),
    CASE WHEN p_last4 ~ '^[0-9]{4}$' THEN p_last4 END,
    CASE WHEN p_expiry ~ '^[0-9]{2}/[0-9]{2}$' THEN p_expiry END,
    now(), p_next_charge_on, p_next_charge_on,
    coalesce(p_billing_interval, 'month'), coalesce(p_setup_included, false), false, 0, NULL, now()
  )
  ON CONFLICT (tenant_id) DO UPDATE SET
    card_token_enc       = EXCLUDED.card_token_enc,
    card_last4           = EXCLUDED.card_last4,
    card_expiry          = EXCLUDED.card_expiry,
    card_saved_at        = EXCLUDED.card_saved_at,
    next_charge_on       = coalesce(p_next_charge_on, s.next_charge_on),
    paid_through         = coalesce(p_next_charge_on, s.paid_through),
    billing_interval     = coalesce(p_billing_interval, s.billing_interval),
    setup_included       = s.setup_included OR coalesce(p_setup_included, false),
    -- A new plan payment starts the plan again; a card change alone keeps a cancellation.
    cancel_at_period_end = CASE WHEN p_next_charge_on IS NULL THEN s.cancel_at_period_end ELSE false END,
    failed_attempts      = 0,
    last_failed_at       = NULL,
    updated_at           = now();
END;
$$;
REVOKE ALL ON FUNCTION save_studio_card_token(UUID, TEXT, TEXT, TEXT, DATE, TEXT, BOOLEAN) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION save_studio_card_token(UUID, TEXT, TEXT, TEXT, DATE, TEXT, BOOLEAN) TO service_role;

-- "Switch to yearly" / "Keep monthly" (and back): takes effect at the next payment.
CREATE OR REPLACE FUNCTION set_my_plan_interval(p_interval TEXT)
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
  IF p_interval NOT IN ('month', 'year') THEN
    RAISE EXCEPTION 'p_interval must be month or year';
  END IF;
  UPDATE studio_subscriptions
     SET pending_interval = CASE WHEN p_interval = billing_interval THEN NULL ELSE p_interval END,
         updated_at = now()
   WHERE tenant_id = v_tenant;
END;
$$;
REVOKE ALL ON FUNCTION set_my_plan_interval(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION set_my_plan_interval(TEXT) TO authenticated;

-- The admin's own plan now also says which switch is waiting.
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
  pending_interval     TEXT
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
         s.paid_through, s.monthly_amount_agorot, (s.tenant_id IS NOT NULL), s.pending_interval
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

