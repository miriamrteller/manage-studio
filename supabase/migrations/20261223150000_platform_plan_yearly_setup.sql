-- OpalSwift's own plan for studios (owner, 23 Dec 2026): monthly or yearly, and an optional
-- set-up fee (included yearly). Prices live in packages/shared/src/platformPlan.ts.
--
-- Payments now fall on the day the paid period started (a yearly plan bought on 10 Jan renews on
-- 10 Jan), not the 1st of each month. period_month stays the label of the period (its first
-- month), so "a period already paid is never charged again" still holds.
--
-- Nothing changes for the three live studios: none has a studio_subscriptions row, and nothing
-- here creates one.

ALTER TABLE studio_subscriptions
  ADD COLUMN IF NOT EXISTS billing_interval TEXT NOT NULL DEFAULT 'month'
    CHECK (billing_interval IN ('month', 'year')),
  ADD COLUMN IF NOT EXISTS setup_included BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS cancel_at_period_end BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS paid_through DATE;

COMMENT ON COLUMN studio_subscriptions.billing_interval IS 'month or year: how often the plan is charged.';
COMMENT ON COLUMN studio_subscriptions.setup_included IS 'The studio gets the set-up session (paid on monthly, included on yearly).';
COMMENT ON COLUMN studio_subscriptions.cancel_at_period_end IS 'The admin cancelled: no further charge; the plan runs to paid_through.';
COMMENT ON COLUMN studio_subscriptions.paid_through IS 'The last paid period ends the day before this date.';

ALTER TABLE platform_payments
  ADD COLUMN IF NOT EXISTS billing_interval TEXT CHECK (billing_interval IS NULL OR billing_interval IN ('month', 'year')),
  ADD COLUMN IF NOT EXISTS setup_agorot INT NOT NULL DEFAULT 0 CHECK (setup_agorot >= 0),
  ADD COLUMN IF NOT EXISTS period_start DATE;

COMMENT ON COLUMN platform_payments.setup_agorot IS 'Part of amount_agorot that is the one-off set-up fee.';
COMMENT ON COLUMN platform_payments.period_start IS 'First day of the period this payment pays for.';

-- The card is saved with the first payment; the plan's interval and set-up are saved with it.
DROP FUNCTION IF EXISTS save_studio_card_token(UUID, TEXT, TEXT, TEXT, DATE);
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
    next_charge_on       = coalesce(EXCLUDED.next_charge_on, s.next_charge_on),
    paid_through         = coalesce(EXCLUDED.next_charge_on, s.paid_through),
    billing_interval     = coalesce(p_billing_interval, s.billing_interval),
    setup_included       = s.setup_included OR coalesce(p_setup_included, false),
    cancel_at_period_end = false,
    failed_attempts      = 0,
    last_failed_at       = NULL,
    updated_at           = now();
END;
$$;
REVOKE ALL ON FUNCTION save_studio_card_token(UUID, TEXT, TEXT, TEXT, DATE, TEXT, BOOLEAN) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION save_studio_card_token(UUID, TEXT, TEXT, TEXT, DATE, TEXT, BOOLEAN) TO service_role;

-- The studio admin's own plan (Settings → Payments → Your OpalSwift plan).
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
  has_subscription     BOOLEAN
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
         s.paid_through, s.monthly_amount_agorot, (s.tenant_id IS NOT NULL)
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

-- "Cancel plan" / "Keep my plan": no further charge; the plan runs to the end of the paid period.
CREATE OR REPLACE FUNCTION set_my_plan_cancelled(p_cancel BOOLEAN)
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
  UPDATE studio_subscriptions
     SET cancel_at_period_end = coalesce(p_cancel, false), updated_at = now()
   WHERE tenant_id = v_tenant;
END;
$$;
REVOKE ALL ON FUNCTION set_my_plan_cancelled(BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION set_my_plan_cancelled(BOOLEAN) TO authenticated;
