-- The document type follows business status, for every invoicing service (owner, 31 Dec 2026:
-- one setting, the rest automatic, for osek patur and osek murshe alike). Trigger
-- tenants_document_types_follow_business_status. Fixture: client-portal seed; Photo is …01.
DO $$
DECLARE
  photo UUID := 'a0000000-0000-4000-8000-000000000001';
  y SMALLINT; g SMALLINT; tb SMALLINT;
BEGIN
  -- 1. New studios: exempt dealer → receipt, company → tax invoice-receipt, on every service.
  INSERT INTO tenants (id, name, subdomain, contact_email, invoicing_provider, legal_profile)
  VALUES ('a0000000-0000-4000-8000-0000000000f1', 'Exempt', 'gi-exempt', 'e@x.test', 'green_invoice',
          '{"business_status": "osek_patur"}'),
         ('a0000000-0000-4000-8000-0000000000f2', 'Company', 'gi-company', 'c@x.test', 'green_invoice',
          '{"business_status": "company"}');
  SELECT ypay_document_type, green_invoice_document_type, takbull_document_type INTO y, g, tb
  FROM tenants WHERE id = 'a0000000-0000-4000-8000-0000000000f1';
  IF (y, g, tb) <> (108, 400, 400) THEN RAISE EXCEPTION 'FAIL exempt dealer at creation % % %', y, g, tb; END IF;
  SELECT ypay_document_type, green_invoice_document_type, takbull_document_type INTO y, g, tb
  FROM tenants WHERE id = 'a0000000-0000-4000-8000-0000000000f2';
  IF (y, g, tb) <> (109, 320, 320) THEN RAISE EXCEPTION 'FAIL company at creation % % %', y, g, tb; END IF;
  RAISE NOTICE 'ok  new studios get the document of their business status';

  -- 2. Becoming an osek murshe switches every service to the tax invoice-receipt; back to patur, to the receipt.
  UPDATE tenants SET legal_profile = '{"business_status": "osek_murshe"}' WHERE id = 'a0000000-0000-4000-8000-0000000000f1';
  SELECT ypay_document_type, green_invoice_document_type, takbull_document_type INTO y, g, tb
  FROM tenants WHERE id = 'a0000000-0000-4000-8000-0000000000f1';
  IF (y, g, tb) <> (109, 320, 320) THEN RAISE EXCEPTION 'FAIL osek murshe got % % %', y, g, tb; END IF;
  UPDATE tenants SET legal_profile = '{"business_status": "osek_patur"}' WHERE id = 'a0000000-0000-4000-8000-0000000000f1';
  SELECT ypay_document_type, green_invoice_document_type, takbull_document_type INTO y, g, tb
  FROM tenants WHERE id = 'a0000000-0000-4000-8000-0000000000f1';
  IF (y, g, tb) <> (108, 400, 400) THEN RAISE EXCEPTION 'FAIL back to osek patur got % % %', y, g, tb; END IF;
  UPDATE tenants SET legal_profile = '{"business_status": "not_registered"}' WHERE id = 'a0000000-0000-4000-8000-0000000000f1';
  SELECT green_invoice_document_type INTO g FROM tenants WHERE id = 'a0000000-0000-4000-8000-0000000000f1';
  IF g <> 400 THEN RAISE EXCEPTION 'FAIL not registered got %', g; END IF;
  RAISE NOTICE 'ok  a change of business status switches the document, both ways';

  -- 3. A type written by hand can't disagree with the status, also with a move to another service.
  UPDATE tenants SET invoicing_provider = 'none', legal_profile = '{"business_status": "osek_patur"}' WHERE id = photo;
  UPDATE tenants SET invoicing_provider = 'green_invoice', green_invoice_document_type = 320, ypay_document_type = 109 WHERE id = photo;
  SELECT ypay_document_type, green_invoice_document_type INTO y, g FROM tenants WHERE id = photo;
  IF (y, g) <> (108, 400) THEN RAISE EXCEPTION 'FAIL a hand-written type kept: % %', y, g; END IF;
  RAISE NOTICE 'ok  the document always matches the business status';

  -- 4. No business status yet: what is stored is left as it is.
  UPDATE tenants SET legal_profile = '{}' WHERE id = photo;
  UPDATE tenants SET green_invoice_document_type = 320 WHERE id = photo;
  SELECT green_invoice_document_type INTO g FROM tenants WHERE id = photo;
  IF g <> 320 THEN RAISE EXCEPTION 'FAIL no status changed it to %', g; END IF;
  RAISE NOTICE 'ok  no status leaves the stored type';

  -- 5. Only 400 and 320.
  BEGIN
    UPDATE tenants SET green_invoice_document_type = 305 WHERE id = photo;
    RAISE EXCEPTION 'FAIL 305 accepted';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  RAISE NOTICE 'ok  only 400 and 320';
END $$;
