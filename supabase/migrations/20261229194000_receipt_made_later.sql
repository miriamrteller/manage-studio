-- Recording a payment by hand and making its receipt are two separate steps (owner, 29 Dec 2026:
-- "needs to be separated").
--
-- * payments.receipt_later: the studio chose "Make it later" while recording this payment. No
--   receipt is asked for until it presses Make receipt (which sets it back to false), and the
--   "payment without a receipt" alert leaves it out. It waits in Finance > Payments > Needs a receipt.
-- * tenants.receipt_make_now: how the studio left the choice the last time, so the form starts that
--   way next time, on any device. Starts on "Make it later" (owner's choice, 29 Dec 2026).
--
-- Additive: new columns with defaults; existing payments and their receipts are unchanged.

ALTER TABLE public.payments
  ADD COLUMN IF NOT EXISTS receipt_later BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE public.tenants
  ADD COLUMN IF NOT EXISTS receipt_make_now BOOLEAN NOT NULL DEFAULT false;
GRANT SELECT (receipt_make_now) ON TABLE public.tenants TO authenticated;
