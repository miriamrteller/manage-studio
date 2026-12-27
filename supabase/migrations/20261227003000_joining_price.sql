-- The joining price (owner, 26 Dec 2026): a lower monthly price for studios that join early, set by
-- the day the studio starts its free trial, kept for 12 months from the first payment, then the
-- normal monthly price. The prices and dates live in packages/shared/src/platformPlan.ts
-- (JOINING_PRICES); the payment handlers write the two columns below.

ALTER TABLE studio_subscriptions ADD COLUMN IF NOT EXISTS joining_price_until DATE;
COMMENT ON COLUMN studio_subscriptions.joining_price_until IS
  'Joining price: monthly_amount_agorot is the joining price until this day (the first payment day + 12 months), then the normal price. Monthly only while it runs. NULL = no joining price.';

ALTER TABLE platform_payments ADD COLUMN IF NOT EXISTS joining_price_agorot INT
  CHECK (joining_price_agorot IS NULL OR joining_price_agorot > 0);
COMMENT ON COLUMN platform_payments.joining_price_agorot IS
  'The joining price (a month) this first payment was taken at; when it is paid, the plan keeps it for 12 months.';

-- No yearly plan while a joining price runs ("Monthly only").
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
  IF p_interval = 'year' AND EXISTS (
    SELECT 1 FROM studio_subscriptions
    WHERE tenant_id = v_tenant AND joining_price_until > (now() AT TIME ZONE 'Asia/Jerusalem')::DATE
  ) THEN
    RAISE EXCEPTION 'joining_price_monthly_only';
  END IF;
  UPDATE studio_subscriptions
     SET pending_interval = CASE WHEN p_interval = billing_interval THEN NULL ELSE p_interval END,
         updated_at = now()
   WHERE tenant_id = v_tenant;
END;
$$;
REVOKE ALL ON FUNCTION set_my_plan_interval(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION set_my_plan_interval(TEXT) TO authenticated;

-- The admin's own plan also says until when its joining price runs, and whether it had a paid plan
-- before (a studio that comes back gets the joining price of the day it comes back).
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
  help_paid_agorot     INT,
  joining_price_until  DATE,
  had_plan_before      BOOLEAN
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
         coalesce(s.help_parts, '{}'::TEXT[]), studio_help_paid_agorot(t.id),
         s.joining_price_until,
         EXISTS (SELECT 1 FROM platform_payments q WHERE q.tenant_id = t.id AND q.status = 'succeeded' AND q.live_price)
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
