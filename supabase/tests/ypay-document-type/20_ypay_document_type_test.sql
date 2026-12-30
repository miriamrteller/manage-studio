-- YPay document type: starts from business status when a studio moves to YPay, follows the status
-- until its YPay keys are saved, then only the owner changes it. An existing studio is never
-- changed by the migration. Owner steps run as the studio's own admin (role authenticated), so a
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
FROM unnest(ARRAY['osek_patur', 'not_registered', 'osek_morshe', 'company']) AS s;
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
SELECT pg_temp.set_status('a0000000-0000-4000-8000-000000000001', 'osek_morshe');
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

-- 6. A choice made before connecting is the owner's too: neither the keys nor the status undo it.
SELECT pg_temp.act_as_service();
INSERT INTO tenants (id, name, subdomain, contact_email, payment_provider, invoicing_provider)
VALUES ('a0000000-0000-4000-8000-0000000000f6', 'chooser', 'yc-chooser', 'y@x.test', 'ypay', 'ypay');
UPDATE tenants SET ypay_document_type = 109 WHERE id = 'a0000000-0000-4000-8000-0000000000f6';
SELECT pg_temp.set_status('a0000000-0000-4000-8000-0000000000f6', 'not_registered');
SELECT pg_temp.expect('a choice made before connecting is kept', pg_temp.doc('a0000000-0000-4000-8000-0000000000f6'), 109);

-- 7. A studio already connected on 109 (from before this change) stays there whatever it saves.
UPDATE tenants SET payment_provider_secret_enc = '\x01', ypay_document_type = 109,
  legal_profile = '{"business_status": "osek_patur"}' WHERE id = 'a0000000-0000-4000-8000-0000000000f6';
UPDATE tenants SET payment_provider = 'ypay', invoicing_provider = 'ypay',
  legal_profile = legal_profile || '{"address": "x"}' WHERE id = 'a0000000-0000-4000-8000-0000000000f6';
SELECT pg_temp.expect('an existing studio is not changed', pg_temp.doc('a0000000-0000-4000-8000-0000000000f6'), 109);
