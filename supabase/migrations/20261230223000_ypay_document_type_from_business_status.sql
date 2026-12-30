-- YPay document type: a studio starts on the document its business status may issue.
--
-- Until now every studio started on 109 (tax invoice-receipt), also an exempt dealer (עוסק פטור),
-- who may issue receipts only. New studios start as an exempt dealer (20261102124709), so anyone
-- who connected YPay and didn't open "Which document does YPay issue?" got the wrong document.
-- Green Invoice and Takbull already start from business status; this gives YPay the same rule.
--
-- The rules, for both a new studio and one that moves to YPay later:
--   * moving to YPay: start from business status (the choice is only on screen after the move,
--     so no owner's choice is overwritten);
--   * before the YPay keys are saved: follow a change of business status, unless the owner chose
--     the other document;
--   * after that only the owner changes it, in Settings.
-- Codes: YPay API documentation 3.0 (25-11-2026), 7.1: 108 receipt, 109 tax invoice-receipt.
--
-- No existing studio is changed: there is deliberately no UPDATE here.

-- SECURITY DEFINER only because the shared mapping is in the private schema, which a studio's own
-- session can't use. It reads and writes nothing but the row being saved.
CREATE OR REPLACE FUNCTION private.prefill_ypay_document_type()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_starts_on SMALLINT := private.ypay_type_for_status(NEW.legal_profile ->> 'business_status');
BEGIN
  IF NOT private.studio_uses_ypay(NEW.payment_provider, NEW.invoicing_provider) THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' OR NOT private.studio_uses_ypay(OLD.payment_provider, OLD.invoicing_provider) THEN
    NEW.ypay_document_type := v_starts_on;
  ELSIF OLD.payment_provider_secret_enc IS NULL
    AND NEW.ypay_document_type = OLD.ypay_document_type
    AND OLD.ypay_document_type = private.ypay_type_for_status(OLD.legal_profile ->> 'business_status') THEN
    NEW.ypay_document_type := v_starts_on;
  END IF;
  RETURN NEW;
END;
$$;

-- One mapping for every invoicing service: 400 in green_invoice_type_for_status is a receipt.
CREATE OR REPLACE FUNCTION private.ypay_type_for_status(p_status TEXT)
RETURNS SMALLINT
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT (CASE WHEN private.green_invoice_type_for_status(p_status) = 400 THEN 108 ELSE 109 END)::SMALLINT;
$$;

CREATE OR REPLACE FUNCTION private.studio_uses_ypay(p_payment TEXT, p_invoicing TEXT)
RETURNS BOOLEAN
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT COALESCE(p_payment = 'ypay', false) OR COALESCE(p_invoicing = 'ypay', false);
$$;

REVOKE EXECUTE ON FUNCTION private.prefill_ypay_document_type() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION private.ypay_type_for_status(TEXT) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION private.studio_uses_ypay(TEXT, TEXT) FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS tenants_prefill_ypay_document_type ON tenants;
CREATE TRIGGER tenants_prefill_ypay_document_type
  BEFORE INSERT OR UPDATE OF payment_provider, invoicing_provider, legal_profile ON tenants
  FOR EACH ROW EXECUTE FUNCTION private.prefill_ypay_document_type();

COMMENT ON COLUMN tenants.ypay_document_type IS
  'YPay document type issued for this studio: 108 receipt, 109 tax invoice-receipt. Starts from business status when the studio moves to YPay; once its YPay keys are saved only the owner changes it (Settings -> Payment).';
