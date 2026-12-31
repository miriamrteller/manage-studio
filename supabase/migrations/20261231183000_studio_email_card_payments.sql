-- Emails to studios: "Card payments" goes the day after a studio's first payment for its plan
-- (packages/shared/src/studioTips.ts), so the facts gain the day that payment went through,
-- and know a studio whose cards go through Takbull. The rest of the function is as it was
-- (20261230010000).
SET lock_timeout = '10s';

-- A row is written when the studio opens the payment page or a charge starts, so created_at can be
-- days before the money. The day it went through is kept from now on, wherever it is marked paid;
-- payments from before have none, and count from created_at.
ALTER TABLE platform_payments ADD COLUMN IF NOT EXISTS paid_at TIMESTAMPTZ;
COMMENT ON COLUMN platform_payments.paid_at IS
  'When the payment went through (set by the database as status becomes succeeded). Null on payments from before 30 Dec 2026.';

CREATE OR REPLACE FUNCTION private.stamp_platform_payment_paid()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.status = 'succeeded' AND NEW.paid_at IS NULL AND (TG_OP = 'INSERT' OR OLD.status <> 'succeeded') THEN
    NEW.paid_at := now();
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION private.stamp_platform_payment_paid() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_platform_payments_paid_at ON platform_payments;
CREATE TRIGGER trg_platform_payments_paid_at
  BEFORE INSERT OR UPDATE OF status ON platform_payments
  FOR EACH ROW EXECUTE FUNCTION private.stamp_platform_payment_paid();

CREATE OR REPLACE FUNCTION private.studio_setup_facts(p_tenant_id UUID)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT jsonb_build_object(
    'skin', t.skin,
    'payment_flow', t.payment_flow,
    'teaches_classes', t.teaches_classes,
    'client_booking', t.client_booking,
    'first', t.setup_first,
    'skipped', to_jsonb(coalesce(t.setup_skipped, '{}')),
    'has_logo', coalesce(nullif(t.logo_url, ''), nullif(t.logo_dark_url, '')) IS NOT NULL,
    'clients', (SELECT count(*) FROM people x WHERE x.tenant_id = t.id),
    'money_imports', (SELECT count(*) FROM finance_import_batches x WHERE x.tenant_id = t.id AND x.undone_at IS NULL),
    'levels', (SELECT count(*) FROM categories x WHERE x.tenant_id = t.id),
    'seasons', (SELECT count(*) FROM seasons x WHERE x.tenant_id = t.id),
    'offerings', (SELECT count(*) FROM offerings x WHERE x.tenant_id = t.id AND x.status = 'active' AND x.offering_type <> 'shop'),
    'enrolments', (SELECT count(*) FROM engagements x WHERE x.tenant_id = t.id AND x.status <> 'shop'),
    'leads', (SELECT count(*) FROM leads x WHERE x.tenant_id = t.id),
    'quotes', (SELECT count(*) FROM quotes x WHERE x.tenant_id = t.id),
    'legal_published', t.legal_pages_published,
    'online_payments', t.payment_provider NOT IN ('offline', 'mock'),
    'pay_words', nullif(btrim(t.offline_payment_instructions), '') IS NOT NULL,
    -- Takbull's keys have their own columns.
    'payments_connected', CASE WHEN t.payment_provider = 'takbull'
                               THEN t.takbull_api_key_enc IS NOT NULL AND t.takbull_api_secret_enc IS NOT NULL
                               ELSE t.payment_provider_secret_enc IS NOT NULL END,
    -- Card payments through Takbull asked for, on the way or on.
    'cards_asked', t.card_payments_state IS NOT NULL,
    -- Not the one-shekel test payments.
    'plan_first_paid_at', (SELECT min(coalesce(x.paid_at, x.created_at)) FROM platform_payments x
                            WHERE x.tenant_id = t.id AND x.status = 'succeeded' AND x.live_price)
  )
    FROM tenants t
   WHERE t.id = p_tenant_id;
$$;
