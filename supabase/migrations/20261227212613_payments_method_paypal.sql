-- =============================================================================
-- 27 Dec 2026: record a PayPal payment. Studios can take PayPal (their own PayPal.Me link,
-- 20261227210444_pay_ways_paypal.sql); "Record a payment" now offers PayPal where it is on.
--
-- payments.payment_method also takes 'paypal'.
-- payments.payer_reference: optional, the PayPal reference the studio typed when recording it
--   (one line, at most 100 characters; the app keeps the same rule, payerReferenceFor). YPay
--   receipts send it as the PayPal method's transactionId, or our payment id when it is blank.
--
-- ADDITIVE. DEPENDENCIES: 20261104072500_payments_method_bit.sql
-- =============================================================================

ALTER TABLE payments DROP CONSTRAINT IF EXISTS payments_payment_method_check;
ALTER TABLE payments ADD CONSTRAINT payments_payment_method_check
  CHECK (payment_method IN ('card', 'cash', 'bank_transfer', 'bit', 'paypal', 'other'));

ALTER TABLE payments ADD COLUMN IF NOT EXISTS payer_reference TEXT;
ALTER TABLE payments
  DROP CONSTRAINT IF EXISTS payments_payer_reference_check,
  ADD CONSTRAINT payments_payer_reference_check
    CHECK (payer_reference IS NULL OR char_length(payer_reference) BETWEEN 1 AND 100);

COMMENT ON COLUMN payments.payer_reference IS
  'Optional reference the studio typed when recording a PayPal payment. Sent on the YPay receipt as transactionId.';
