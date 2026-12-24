-- Create a receipt now, send it later (owner, 24 Dec 2026).
--
-- * payments.document_send_after_issue: false when the studio pressed "Create receipt"; the
--   receipt is then made but not emailed until the studio presses "Send receipt". True (the
--   default) keeps every existing flow as it is: a recorded payment's receipt is emailed at once.
-- * payments.document_sent_at / document_sent_via: when and how the receipt last went to the
--   client (email, or the studio's own WhatsApp with a link).
-- * payments.receipt_link_token: the random key in the WhatsApp link. It opens this one receipt
--   and nothing else; made on the first WhatsApp send.
-- * document_queue 'unsure': the invoicing service didn't answer in time, so it may have made
--   the receipt. Never retried on its own (a second receipt would be a second legal document);
--   the studio looks once and says. 'dropped': the studio said it wasn't made, so a new try
--   may start.
--
-- Additive: new columns with defaults, a wider status check, and the one-receipt index now
-- also counts 'unsure'. Existing rows are unchanged.

ALTER TABLE public.payments
  ADD COLUMN IF NOT EXISTS document_send_after_issue BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS document_sent_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS document_sent_via TEXT,
  ADD COLUMN IF NOT EXISTS receipt_link_token UUID;

ALTER TABLE public.payments
  DROP CONSTRAINT IF EXISTS payments_document_sent_via_check;
ALTER TABLE public.payments
  ADD CONSTRAINT payments_document_sent_via_check
  CHECK (document_sent_via IS NULL OR document_sent_via IN ('email', 'whatsapp'));

CREATE UNIQUE INDEX IF NOT EXISTS idx_payments_receipt_link_token
  ON public.payments(receipt_link_token)
  WHERE receipt_link_token IS NOT NULL;

ALTER TABLE public.document_queue
  DROP CONSTRAINT IF EXISTS document_queue_status_check;
ALTER TABLE public.document_queue
  ADD CONSTRAINT document_queue_status_check
  CHECK (status IN ('pending', 'processing', 'succeeded', 'dead', 'not_issued', 'unsure', 'dropped'));

-- One receipt per payment: a second press, a second tab or a retry can't queue another while
-- one is being made or may have been made.
DROP INDEX IF EXISTS public.idx_document_queue_one_active;
CREATE UNIQUE INDEX idx_document_queue_one_active ON public.document_queue(payment_id, document_kind)
  WHERE status IN ('pending', 'processing', 'unsure');
