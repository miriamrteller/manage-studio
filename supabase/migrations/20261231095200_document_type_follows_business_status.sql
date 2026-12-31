-- =============================================================================
-- The document a studio issues follows its business status, and nothing else (owner,
-- 31 Dec 2026: "they should not have to change anything more than a single setting, we do
-- everything else automatically"; "I hope we do this for patur as well").
--
-- Until now each invoicing service had its own "Which document?" choice, prefilled from business
-- status once and then never switched. A studio that became an osek murshe had to change its
-- business status AND each document choice. Now one trigger sets all three columns from
-- legal_profile.business_status on every insert and update:
--   exempt dealer (osek_patur), not yet registered → receipt:            YPay 108, Green Invoice / Takbull 400
--   licensed dealer (osek_murshe), company        → tax invoice-receipt: YPay 109, Green Invoice / Takbull 320
-- No status set: the stored types are left as they are.
-- Same rule as packages/shared/src/documentForStatus.ts (document-for-status.test.ts checks
-- they agree). [[ACCOUNTANT: confirm]] the mapping (item A1).
--
-- Documents already issued never change: each payment keeps payments.issued_document_kind and
-- the provider's own document. No rows are updated here: every studio in production already
-- issues the document its status asks for with its current service (checked 31 Dec 2026), and
-- the other columns follow on the studio's next save of any setting.
-- =============================================================================

SET lock_timeout = '10s';

CREATE OR REPLACE FUNCTION private.document_types_follow_business_status()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_status TEXT := NEW.legal_profile ->> 'business_status';
  v_receipt BOOLEAN;
BEGIN
  IF v_status IN ('osek_patur', 'not_registered') THEN
    v_receipt := true;
  ELSIF v_status IN ('osek_murshe', 'company') THEN
    v_receipt := false;
  ELSE
    RETURN NEW;
  END IF;
  NEW.ypay_document_type          := CASE WHEN v_receipt THEN 108 ELSE 109 END;
  NEW.green_invoice_document_type := CASE WHEN v_receipt THEN 400 ELSE 320 END;
  NEW.takbull_document_type       := CASE WHEN v_receipt THEN 400 ELSE 320 END;
  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION private.document_types_follow_business_status() FROM PUBLIC, anon, authenticated;

-- The two insert-only prefills are replaced by the rule above (it covers insert too).
DROP TRIGGER IF EXISTS tenants_prefill_green_invoice_document_type ON tenants;
DROP TRIGGER IF EXISTS tenants_prefill_takbull_document_type ON tenants;
-- safe: trigger functions only, called by the two triggers dropped just above, never by the app.
DROP FUNCTION IF EXISTS private.prefill_green_invoice_document_type();
-- safe: trigger functions only, called by the two triggers dropped just above, never by the app.
DROP FUNCTION IF EXISTS private.prefill_takbull_document_type();

DROP TRIGGER IF EXISTS tenants_document_types_follow_business_status ON tenants;
CREATE TRIGGER tenants_document_types_follow_business_status
  BEFORE INSERT OR UPDATE ON tenants
  FOR EACH ROW EXECUTE FUNCTION private.document_types_follow_business_status();

-- A document waiting in the queue keeps the type it was given when it was queued, so a status
-- change before it is issued (or between retries) never changes it. A refund's is the type of the
-- document it credits (payments.issued_document_kind of the original), so a refund after
-- patur -> murshe credits the receipt that was issued, not a tax invoice that never was.
-- NULL (rows queued before this): the studio's current type, as before.
ALTER TABLE document_queue
  ADD COLUMN IF NOT EXISTS sale_document_kind TEXT
  CONSTRAINT document_queue_sale_document_kind_check CHECK (sale_document_kind IN ('receipt', 'tax_invoice_receipt'));

-- A card charge keeps the document it asked the provider for, so the provider's notice (which may
-- come after a status change) records what was asked, and a refund of it credits that.
ALTER TABLE payments
  ADD COLUMN IF NOT EXISTS sale_document_kind TEXT
  CONSTRAINT payments_sale_document_kind_check CHECK (sale_document_kind IN ('receipt', 'tax_invoice_receipt'));

COMMENT ON COLUMN payments.sale_document_kind IS
  'The document asked for with a card charge (Takbull, YPay), fixed when the charge was made. NULL: not a card charge, or made before this.';

COMMENT ON COLUMN document_queue.sale_document_kind IS
  'Fixed when queued: the sale document (receipt / tax_invoice_receipt) for a sale, or the kind of the original document a refund credits. NULL: the studio''s current type.';

COMMENT ON COLUMN tenants.ypay_document_type IS
  'YPay document for sales: 108 receipt, 109 invoice-receipt. Follows legal_profile.business_status (trigger tenants_document_types_follow_business_status).';
COMMENT ON COLUMN tenants.green_invoice_document_type IS
  'Green Invoice document for sales: 400 receipt, 320 tax invoice-receipt. Follows legal_profile.business_status (trigger tenants_document_types_follow_business_status).';
COMMENT ON COLUMN tenants.takbull_document_type IS
  'Takbull document for sales: 400 receipt, 320 tax invoice-receipt. Follows legal_profile.business_status (trigger tenants_document_types_follow_business_status).';
