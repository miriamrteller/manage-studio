-- One press of "Save" records one payment (bug 29 Dec 2026: the same cash payment was recorded
-- twice, 28 seconds apart, and each got its own receipt).
--
-- * payments.record_request_key: the key the "Record a payment" form sends with each payment it
--   records. The form keeps the same key until something in it changes, so pressing Save again,
--   a retry after a lost reply, or a second tab sends the same key. record-payment and
--   record-job-payment then return the payment already recorded, instead of a second one with a
--   second receipt. Null for every other payment (card, imports, older rows).
--
-- Additive: a new nullable column and a partial unique index; existing rows are unchanged.

ALTER TABLE public.payments
  ADD COLUMN IF NOT EXISTS record_request_key UUID;

CREATE UNIQUE INDEX IF NOT EXISTS payments_record_request_key_uniq
  ON public.payments (tenant_id, record_request_key)
  WHERE record_request_key IS NOT NULL;
