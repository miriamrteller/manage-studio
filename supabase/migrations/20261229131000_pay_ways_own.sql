-- =============================================================================
-- 29 Dec 2026 (owner: "add other in payment options, eg zell, custom"): a studio's own ways to
-- be paid directly, next to Bit, PayPal, bank transfer, cash and cheque, for every studio.
--
-- The studio names each way itself (Zelle, Venmo, Wise …) and writes what clients need to pay
-- it, on Settings > Online payments. Clients see it wherever they see the other ways, and may
-- send a payment screenshot when the studio ticked "Ask for a payment screenshot". Nothing goes
-- through OpalSwift and nothing is marked paid by itself.
--
-- tenant_pay_ways.accepts_own / own_ways: the switch, and up to 5 ways as
--   [{ "id": "w1", "name": "Zelle", "details": "...", "proof": true }]. The app keeps the
--   rules for each way (cleanOwnWays in packages/shared/src/paymentMethods.ts); the database
--   keeps it a small array.
-- client_payment_proofs.pay_method and job_photo_orders.pay_method also take 'own:<id>'.
--
-- ADDITIVE: every studio starts with no own ways. DEPENDENCIES:
--   20261227210444_pay_ways_paypal.sql
-- =============================================================================

ALTER TABLE tenant_pay_ways
  ADD COLUMN IF NOT EXISTS accepts_own BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS own_ways    JSONB   NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE tenant_pay_ways
  DROP CONSTRAINT IF EXISTS tenant_pay_ways_own_ways_check,
  ADD CONSTRAINT tenant_pay_ways_own_ways_check
    CHECK (jsonb_typeof(own_ways) = 'array' AND jsonb_array_length(own_ways) <= 5 AND octet_length(own_ways::text) <= 4000);

COMMENT ON COLUMN tenant_pay_ways.own_ways IS
  'The studio''s own ways to be paid (Zelle, Venmo …): up to 5 of { id, name, details, proof }. Shown to clients while accepts_own is on.';

ALTER TABLE client_payment_proofs
  DROP CONSTRAINT IF EXISTS client_payment_proofs_pay_method_check,
  ADD CONSTRAINT client_payment_proofs_pay_method_check
    CHECK (pay_method IS NULL OR pay_method IN ('bit', 'paypal', 'bank', 'cash', 'cheque') OR pay_method ~ '^own:[a-z0-9]{1,12}$');

ALTER TABLE job_photo_orders
  DROP CONSTRAINT IF EXISTS job_photo_orders_pay_method_check,
  ADD CONSTRAINT job_photo_orders_pay_method_check
    CHECK (pay_method IS NULL OR pay_method IN ('bit', 'paypal', 'bank', 'cash', 'cheque') OR pay_method ~ '^own:[a-z0-9]{1,12}$');

-- Record a payment: a payment made by one of the studio's own ways is recorded as 'other'
-- (already allowed by payments_payment_method_check) with the way's name kept here. The
-- receipt names it (YPay: method 6 "app" with app_type "other"; Takbull: a custom payment by name).
ALTER TABLE payments ADD COLUMN IF NOT EXISTS payment_method_name TEXT;
ALTER TABLE payments
  DROP CONSTRAINT IF EXISTS payments_payment_method_name_check,
  ADD CONSTRAINT payments_payment_method_name_check
    CHECK (payment_method_name IS NULL OR char_length(payment_method_name) BETWEEN 1 AND 40);

COMMENT ON COLUMN payments.payment_method_name IS
  'The studio''s own way a payment recorded as ''other'' was made by ("Zelle"). Shown on the receipt.';
