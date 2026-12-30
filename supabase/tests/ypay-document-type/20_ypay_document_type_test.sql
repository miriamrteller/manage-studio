-- YPay document type: starts from business status when a studio moves to YPay and follows it until
-- the owner picks a type or saves YPay keys; then only the owner changes it. What the migration does
-- to studios that were there before it is 30_ and 40_. Owner steps run as the studio's own admin (role authenticated), so a
-- missing right on the private mapping would fail here. Fixture: client-portal seed; Photo is …01.
SET app.encryption_key = 'ypay-document-type-test-key';

CREATE FUNCTION pg_temp.doc(p_tenant uuid) RETURNS smallint LANGUAGE sql AS
  $$ SELECT ypay_document_type FROM public.tenants WHERE id = p_tenant $$;

CREATE FUNCTION pg_temp.expect(p_what text, p_got int, p_want int) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF p_got IS DISTINCT FROM p_want THEN RAISE EXCEPTION 'FAIL %: % instead of %', p_what, p_got, p_want; END IF;
  RAISE NOTICE 'ok  %', p_what;
END $$;

-- Business status as Settings -> Legal stores it, by the service (the RPC checks are tested elsewhere).
CREATE FUNCTION pg_temp.set_status(p_tenant uuid, p_status text) RETURNS void LANGUAGE sql AS
  $$ UPDATE public.tenants SET legal_profile = legal_profile || jsonb_build_object('business_status', p_status) WHERE id = p_tenant $$;

CREATE FUNCTION pg_temp.act_as_photo_admin() RETURNS void LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claims', '{"sub":"b0000000-0000-4000-8000-00000000000e","role":"authenticated"}', false);
  SELECT set_config('request.jwt.claim.sub', 'b0000000-0000-4000-8000-00000000000e', false);
$$;
CREATE FUNCTION pg_temp.act_as_service() RETURNS void LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claims', '{"role":"service_role"}', false);
  SELECT set_config('request.jwt.claim.sub', '', false);
$$;

-- 1. Created on YPay: every business status, and no status given (a new studio is an exempt dealer).
SELECT pg_temp.act_as_service();
INSERT INTO tenants (name, subdomain, contact_email, payment_provider, invoicing_provider, legal_profile)
SELECT s, 'yp-' || replace(s, '_', '-'), 'y@x.test', 'ypay', 'ypay', jsonb_build_object('business_status', s)
FROM unnest(ARRAY['osek_patur', 'not_registered', 'osek_murshe', 'company']) AS s;
INSERT INTO tenants (name, subdomain, contact_email, payment_provider, invoicing_provider)
VALUES ('default', 'yp-default', 'y@x.test', 'ypay', 'ypay');
INSERT INTO tenants (name, subdomain, contact_email, payment_provider, invoicing_provider, legal_profile)
VALUES ('unknown', 'yp-unknown', 'y@x.test', 'ypay', 'ypay', '{}');
SELECT pg_temp.expect('created on YPay: ' || name, ypay_document_type,
  CASE WHEN name IN ('osek_patur', 'not_registered', 'default') THEN 108 ELSE 109 END)
FROM tenants WHERE subdomain LIKE 'yp-%';

-- 2. Photo pays at the studio, then its admin moves it to YPay: a receipt for an exempt dealer.
UPDATE tenants SET payment_provider = 'offline', invoicing_provider = 'none',
  legal_profile = '{"business_status": "osek_patur"}' WHERE id = 'a0000000-0000-4000-8000-000000000001';
SELECT pg_temp.expect('not on YPay: nothing is touched', pg_temp.doc('a0000000-0000-4000-8000-000000000001'), 109);
SELECT pg_temp.act_as_photo_admin();
SET ROLE authenticated;
UPDATE public.tenants SET payment_provider = 'ypay' WHERE id = 'a0000000-0000-4000-8000-000000000001';
RESET ROLE;
SELECT pg_temp.expect('an exempt dealer moving to YPay starts on a receipt', pg_temp.doc('a0000000-0000-4000-8000-000000000001'), 108);

-- 3. Before the keys are saved the document follows a corrected business status.
SELECT pg_temp.set_status('a0000000-0000-4000-8000-000000000001', 'osek_murshe');
SELECT pg_temp.expect('status corrected before connecting: tax invoice-receipt', pg_temp.doc('a0000000-0000-4000-8000-000000000001'), 109);
SELECT pg_temp.set_status('a0000000-0000-4000-8000-000000000001', 'osek_patur');
SELECT pg_temp.expect('and back: receipt', pg_temp.doc('a0000000-0000-4000-8000-000000000001'), 108);

-- 4. Saving the keys keeps it, also when the owner saves them again.
SET ROLE authenticated;
SELECT save_tenant_ypay_credentials('client', 'secret');
SELECT save_tenant_ypay_credentials('client', 'secret-2');
RESET ROLE;
SELECT pg_temp.expect('connecting keeps the receipt', pg_temp.doc('a0000000-0000-4000-8000-000000000001'), 108);

-- 5. Once connected, a change of status never switches it; the owner does.
SELECT pg_temp.set_status('a0000000-0000-4000-8000-000000000001', 'company');
SELECT pg_temp.expect('connected: business status does not switch it', pg_temp.doc('a0000000-0000-4000-8000-000000000001'), 108);
SET ROLE authenticated;
UPDATE public.tenants SET ypay_document_type = 109 WHERE id = 'a0000000-0000-4000-8000-000000000001';
SELECT save_tenant_ypay_credentials('client', 'secret-3');
RESET ROLE;
SELECT pg_temp.expect('the owner''s choice is kept', pg_temp.doc('a0000000-0000-4000-8000-000000000001'), 109);

-- 6. The owner's pick is kept before connecting too: through status changes, away from YPay and back.
SELECT pg_temp.act_as_service();
INSERT INTO tenants (id, name, subdomain, contact_email, payment_provider, invoicing_provider)
VALUES ('a0000000-0000-4000-8000-0000000000f6', 'chooser', 'yc-chooser', 'y@x.test', 'ypay', 'ypay');
UPDATE tenants SET ypay_document_type = 109 WHERE id = 'a0000000-0000-4000-8000-0000000000f6';
SELECT pg_temp.set_status('a0000000-0000-4000-8000-0000000000f6', 'company');
SELECT pg_temp.set_status('a0000000-0000-4000-8000-0000000000f6', 'osek_patur');
SELECT pg_temp.expect('a pick made before connecting is kept', pg_temp.doc('a0000000-0000-4000-8000-0000000000f6'), 109);
UPDATE tenants SET payment_provider = 'offline', invoicing_provider = 'none' WHERE id = 'a0000000-0000-4000-8000-0000000000f6';
UPDATE tenants SET payment_provider = 'ypay', invoicing_provider = 'ypay' WHERE id = 'a0000000-0000-4000-8000-0000000000f6';
SELECT pg_temp.expect('leaving YPay and coming back keeps the pick', pg_temp.doc('a0000000-0000-4000-8000-0000000000f6'), 109);

-- 7. Receipts switched off and on again on a connected studio (documents through YPay, paid offline).
UPDATE tenants SET payment_provider = 'offline', invoicing_provider = 'none' WHERE id = 'a0000000-0000-4000-8000-000000000001';
SELECT pg_temp.set_status('a0000000-0000-4000-8000-000000000001', 'osek_patur');
UPDATE tenants SET invoicing_provider = 'ypay' WHERE id = 'a0000000-0000-4000-8000-000000000001';
SELECT pg_temp.expect('switching receipts off and on keeps the document', pg_temp.doc('a0000000-0000-4000-8000-000000000001'), 109);

-- 8. A pick saved in the same step as the move to YPay wins.
INSERT INTO tenants (id, name, subdomain, contact_email, payment_provider, invoicing_provider)
VALUES ('a0000000-0000-4000-8000-0000000000f8', 'both', 'yc-both', 'y@x.test', 'offline', 'none');
UPDATE tenants SET payment_provider = 'ypay', ypay_document_type = 109 WHERE id = 'a0000000-0000-4000-8000-0000000000f8';
SELECT pg_temp.expect('a pick saved with the move wins', pg_temp.doc('a0000000-0000-4000-8000-0000000000f8'), 109);

-- 9. A status emptied or unknown changes nothing.
INSERT INTO tenants (id, name, subdomain, contact_email, payment_provider, invoicing_provider)
VALUES ('a0000000-0000-4000-8000-0000000000f9', 'emptied', 'yc-emptied', 'y@x.test', 'ypay', 'ypay');
UPDATE tenants SET legal_profile = '{}' WHERE id = 'a0000000-0000-4000-8000-0000000000f9';
SELECT pg_temp.expect('an emptied status keeps the receipt', pg_temp.doc('a0000000-0000-4000-8000-0000000000f9'), 108);
SELECT pg_temp.set_status('a0000000-0000-4000-8000-0000000000f9', 'something new');
SELECT pg_temp.expect('an unknown status keeps the receipt', pg_temp.doc('a0000000-0000-4000-8000-0000000000f9'), 108);

-- 10. Keys left from another provider are not YPay's: the status is still followed.
INSERT INTO tenants (id, name, subdomain, contact_email, payment_provider, invoicing_provider, payment_provider_secret_enc, legal_profile)
VALUES ('a0000000-0000-4000-8000-0000000000fa', 'old keys', 'yc-old-keys', 'y@x.test', 'grow', 'grow', '\x01', '{"business_status": "company"}');
UPDATE tenants SET payment_provider = 'ypay', invoicing_provider = 'ypay' WHERE id = 'a0000000-0000-4000-8000-0000000000fa';
SELECT pg_temp.expect('a company moving to YPay: tax invoice-receipt', pg_temp.doc('a0000000-0000-4000-8000-0000000000fa'), 109);
SELECT pg_temp.set_status('a0000000-0000-4000-8000-0000000000fa', 'osek_patur');
SELECT pg_temp.expect('another provider''s keys do not settle it', pg_temp.doc('a0000000-0000-4000-8000-0000000000fa'), 108);
