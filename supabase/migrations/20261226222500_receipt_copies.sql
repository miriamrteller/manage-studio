-- Receipts for your accountant (owner, 24 and 26 Dec 2026).
--
-- Takbull gives OpalSwift no file for a receipt, but it can email a copy of every document to
-- the business (UpdateDocumentSettings: EmailDocumentToMerchantAsCopy + MerchantEmailToSendCopy,
-- https://api.takbull.co.il/ApiDocs). Each studio gets a private address,
-- receipts-<token>@<platform domain>, set as that copy address when the studio saves
-- Settings › Your receipts. The email worker passes each copy to client-pay-direct, which saves
-- the PDF on the one payment of that studio with that receipt number (payments.document_pdf_path,
-- bucket legal-documents). Rules: packages/shared/src/receiptCopies.ts.

-- One row per studio, server only (no grant to anon or authenticated): the token is what lets
-- mail into a studio's receipts, so it is kept off tenants, whose columns studios can read.
CREATE TABLE IF NOT EXISTS receipt_copy_addresses (
  tenant_id   UUID        PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
  token       TEXT        NOT NULL UNIQUE CHECK (token ~ '^[a-z2-7]{24}$'),
  forward_to  TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
COMMENT ON TABLE receipt_copy_addresses IS
  'Private receipts-<token>@ address set as the invoicing service''s copy address. Server only.';
COMMENT ON COLUMN receipt_copy_addresses.forward_to IS
  'Where the studio wants its own copy of every receipt (Settings › Your receipts); null = no copy. We pass each copy on.';
ALTER TABLE receipt_copy_addresses ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE receipt_copy_addresses FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE receipt_copy_addresses TO service_role;

-- A copy that couldn't be put on a payment: no payment with its number yet (the copy can come
-- before the payment's notice; tried again by expire-scheduling-holds), or more than one
-- (never guessed). Never shown to anyone. Files in legal-documents under receipt-copies-held/.
CREATE TABLE IF NOT EXISTS receipt_copies_held (
  id               UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id        UUID        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  message_id       TEXT        NOT NULL,
  document_number  TEXT        NOT NULL,
  file_path        TEXT        NOT NULL,
  reason           TEXT        NOT NULL CHECK (reason IN ('not_yet', 'ambiguous')),
  attempts         INT         NOT NULL DEFAULT 0,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT receipt_copies_held_once UNIQUE (tenant_id, message_id, document_number)
);
CREATE INDEX IF NOT EXISTS receipt_copies_held_waiting
  ON receipt_copies_held (created_at) WHERE reason = 'not_yet';
COMMENT ON TABLE receipt_copies_held IS
  'Emailed receipt copies not yet on a payment. Server only; never shown to a studio.';
ALTER TABLE receipt_copies_held ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE receipt_copies_held FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE receipt_copies_held TO service_role;

-- Finding a studio's payment by receipt number.
CREATE INDEX IF NOT EXISTS payments_tenant_document_number
  ON payments (tenant_id, external_document_number) WHERE external_document_number IS NOT NULL;
