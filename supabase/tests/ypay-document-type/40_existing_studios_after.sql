-- The migration changed no studio's document, and what those studios save afterwards doesn't either.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM tenants t JOIN before_it b USING (id) WHERE t.ypay_document_type <> b.ypay_document_type) THEN
    RAISE EXCEPTION 'FAIL the migration changed a studio''s document';
  END IF;
  RAISE NOTICE 'ok  the migration changes no studio''s document';

  UPDATE tenants SET legal_profile = '{"business_status": "company"}' WHERE subdomain LIKE 'old-_';
  UPDATE tenants SET legal_profile = '{"business_status": "osek_patur"}' WHERE subdomain LIKE 'old-_';
  UPDATE tenants SET payment_provider = 'ypay', invoicing_provider = 'ypay' WHERE subdomain LIKE 'old-_';
  IF EXISTS (SELECT 1 FROM tenants WHERE subdomain IN ('old-1', 'old-2', 'old-3') AND ypay_document_type <> 109) THEN
    RAISE EXCEPTION 'FAIL a studio already on YPay was switched by an ordinary save';
  END IF;
  IF (SELECT ypay_document_type FROM tenants WHERE subdomain = 'old-4') <> 108 THEN
    RAISE EXCEPTION 'FAIL a receipt was switched to a tax invoice-receipt';
  END IF;
  RAISE NOTICE 'ok  studios already on YPay keep their document whatever they save';
  IF (SELECT ypay_document_type FROM tenants WHERE subdomain = 'old-5') <> 108 THEN
    RAISE EXCEPTION 'FAIL an exempt dealer moving to YPay later did not start on a receipt';
  END IF;
  RAISE NOTICE 'ok  a studio that moves to YPay later starts right';
END $$;
