-- Takbull's "paid" answer to a saved-card charge, kept with the charge attempt as soon as it comes.
-- takbull_orders is written by the server alone (no policy lets a signed-in person write it), so a
-- payment that Takbull said was paid but we couldn't save is finished from this answer by the next
-- run, never from anything a person could write. The amount is the amount that was charged: the
-- payment is saved only if it still matches.
SET lock_timeout = '10s';

ALTER TABLE takbull_orders
  ADD COLUMN IF NOT EXISTS paid_order_ref TEXT,
  ADD COLUMN IF NOT EXISTS paid_amount_minor BIGINT CHECK (paid_amount_minor IS NULL OR paid_amount_minor > 0),
  ADD COLUMN IF NOT EXISTS paid_at TIMESTAMPTZ;

COMMENT ON COLUMN takbull_orders.paid_order_ref IS
  'Takbull''s order for a charge it answered "paid" (ChargeToken). Set by the server only.';
COMMENT ON COLUMN takbull_orders.paid_amount_minor IS
  'The amount charged, in agorot, when Takbull answered "paid". Set by the server only.';
COMMENT ON COLUMN takbull_orders.paid_at IS
  'When Takbull answered "paid". Set by the server only.';
