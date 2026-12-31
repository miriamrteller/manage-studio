-- YPay document type: a studio starts on the document its business status may issue.
--
-- Until now every studio started on 109 (tax invoice-receipt), also an exempt dealer (עוסק פטור),
-- who may issue receipts only. New studios start as an exempt dealer (20261102124709), so anyone
-- who connected YPay and didn't open "Which document does YPay issue?" got the wrong document.
-- Green Invoice and Takbull already start from business status; this gives YPay the same rule.
--
-- The rule: while the type is not settled, a studio that uses YPay has the type its business status
-- may issue. It is settled, for good, when the owner picks a type or the studio's YPay keys are
-- saved; from then on only the owner changes it, in Settings. A status we don't know changes nothing.
-- Codes: YPay API documentation 3.0 (25-11-2026), 7.1: 108 receipt, 109 tax invoice-receipt.
SET lock_timeout = '10s';

ALTER TABLE tenants
  ADD COLUMN IF NOT EXISTS ypay_document_type_settled BOOLEAN NOT NULL DEFAULT false;

COMMENT ON COLUMN tenants.ypay_document_type_settled IS
  'True once the owner picked the YPay document type or saved YPay keys: business status then never changes it.';
COMMENT ON COLUMN tenants.ypay_document_type IS
  'YPay document type issued for this studio: 108 receipt, 109 tax invoice-receipt. Starts from business status when the studio moves to YPay; once settled (ypay_document_type_settled) only the owner changes it (Settings -> Payment).';

-- Readable like every other tenants column (supabase/tests/security); it says nothing private.
GRANT SELECT (ypay_document_type_settled) ON TABLE tenants TO authenticated;

-- No studio's document type is changed: every studio on YPay today, and every studio that already
-- has a receipt, is marked settled, so it stays exactly as it is.
-- safe: fills only the new internal column above, never something a studio saved.
UPDATE tenants SET ypay_document_type_settled = true
WHERE payment_provider = 'ypay' OR invoicing_provider = 'ypay' OR ypay_document_type = 108;

-- The owner's pick. Runs only when the type itself is saved, and (by its name) before the trigger
-- below, so a pick saved together with a move to YPay wins.
CREATE OR REPLACE FUNCTION private.pick_ypay_document_type()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.ypay_document_type_settled := true;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS tenants_pick_ypay_document_type ON tenants;
CREATE TRIGGER tenants_pick_ypay_document_type
  BEFORE UPDATE OF ypay_document_type ON tenants
  FOR EACH ROW EXECUTE FUNCTION private.pick_ypay_document_type();

-- SECURITY DEFINER only because the shared mapping is in the private schema, which a studio's own
-- session can't use. It reads and writes nothing but the row being saved.
CREATE OR REPLACE FUNCTION private.prefill_ypay_document_type()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_status TEXT := NEW.legal_profile ->> 'business_status';
BEGIN
  IF NEW.ypay_document_type_settled
    OR ('ypay' IS DISTINCT FROM NEW.payment_provider AND 'ypay' IS DISTINCT FROM NEW.invoicing_provider) THEN
    RETURN NEW;
  END IF;

  IF v_status IN ('not_registered', 'osek_patur', 'osek_murshe', 'company') THEN
    -- One mapping for every invoicing service: 400 there is a receipt.
    NEW.ypay_document_type :=
      CASE WHEN private.green_invoice_type_for_status(v_status) = 400 THEN 108 ELSE 109 END;
  END IF;

  -- The keys column is shared by all providers: keys left from another one don't change here.
  IF TG_OP = 'UPDATE'
    AND NEW.payment_provider_secret_enc IS NOT NULL
    AND NEW.payment_provider_secret_enc IS DISTINCT FROM OLD.payment_provider_secret_enc THEN
    NEW.ypay_document_type_settled := true;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS tenants_prefill_ypay_document_type ON tenants;
CREATE TRIGGER tenants_prefill_ypay_document_type
  BEFORE INSERT OR UPDATE OF payment_provider, invoicing_provider, legal_profile, payment_provider_secret_enc ON tenants
  FOR EACH ROW EXECUTE FUNCTION private.prefill_ypay_document_type();

REVOKE EXECUTE ON FUNCTION private.pick_ypay_document_type() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION private.prefill_ypay_document_type() FROM PUBLIC, anon, authenticated;
