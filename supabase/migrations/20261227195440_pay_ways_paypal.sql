-- =============================================================================
-- 24 Dec 2026 (owner yes, "build it as drawn"): PayPal as one more way clients pay the
-- studio directly, next to Bit, bank transfer, cash and cheque, for every studio.
--
-- The studio pastes its own PayPal.Me link on Settings > Online payments. Clients open it
-- with the amount and currency already at the end (paypal.me/name/250ILS, as PayPal's help
-- page shows: https://www.paypal.com/paypalme/pages/faqs), pay, and send a screenshot, as
-- for Bit. Nothing goes through OpalSwift and nothing is marked paid by itself.
--
-- tenant_pay_ways.accepts_paypal / paypal_me: the switch and the PayPal.Me name alone
--   (letters, digits, dot, dash, underscore; the app keeps the same rule, payPalMeName).
-- client_payment_proofs.pay_method and job_photo_orders.pay_method also take 'paypal'.
--
-- ADDITIVE: every studio starts with PayPal off. DEPENDENCIES:
--   20261123130935_studio_pay_ways_everywhere.sql, 20261122213218_photo_order_payment_screenshot.sql
-- =============================================================================

ALTER TABLE tenant_pay_ways
  ADD COLUMN IF NOT EXISTS accepts_paypal BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS paypal_me      TEXT;

ALTER TABLE tenant_pay_ways
  DROP CONSTRAINT IF EXISTS tenant_pay_ways_paypal_me_check,
  ADD CONSTRAINT tenant_pay_ways_paypal_me_check
    CHECK (paypal_me IS NULL OR (char_length(paypal_me) BETWEEN 1 AND 64 AND paypal_me ~ '^[A-Za-z0-9._-]+$'));

COMMENT ON COLUMN tenant_pay_ways.paypal_me IS
  'The studio''s PayPal.Me name (paypal.me/<name>). Clients open it with the amount filled in, then send a screenshot.';

ALTER TABLE client_payment_proofs
  DROP CONSTRAINT IF EXISTS client_payment_proofs_pay_method_check,
  ADD CONSTRAINT client_payment_proofs_pay_method_check
    CHECK (pay_method IS NULL OR pay_method IN ('bit', 'paypal', 'bank', 'cash', 'cheque'));

ALTER TABLE job_photo_orders
  DROP CONSTRAINT IF EXISTS job_photo_orders_pay_method_check,
  ADD CONSTRAINT job_photo_orders_pay_method_check
    CHECK (pay_method IS NULL OR pay_method IN ('bit', 'paypal', 'bank', 'cash', 'cheque'));
