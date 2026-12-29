-- "Email to client" and "Email to me" on every payment (owner, 29 Dec 2026).
--
-- * payments.document_copy_to_studio: false when the studio unticked "Email to me" while recording
--   the payment, or made the receipt without sending it. Its own copy then goes only when it
--   presses Send with that box ticked. True (the default) keeps every existing flow as it is.
--   (Its partner for the client is payments.document_send_after_issue, from 24 Dec 2026.)
-- * tenants.receipt_email_client / receipt_email_studio: how the studio left the two boxes the
--   last time it recorded a payment, so they start that way next time, on any device. Written by
--   record-payment and record-job-payment.
--
-- Additive: new columns with defaults; existing rows are unchanged.

ALTER TABLE public.payments
  ADD COLUMN IF NOT EXISTS document_copy_to_studio BOOLEAN NOT NULL DEFAULT true;

ALTER TABLE public.tenants
  ADD COLUMN IF NOT EXISTS receipt_email_client BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS receipt_email_studio BOOLEAN NOT NULL DEFAULT true;
GRANT SELECT (receipt_email_client, receipt_email_studio) ON TABLE public.tenants TO authenticated;
