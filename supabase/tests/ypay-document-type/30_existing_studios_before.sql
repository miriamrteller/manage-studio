-- Studios as they were before the migration: written without triggers, not settled.
SET session_replication_role = replica;
INSERT INTO tenants (name, subdomain, contact_email, payment_provider, invoicing_provider, ypay_document_type, payment_provider_secret_enc, legal_profile) VALUES
 ('connected exempt on 109', 'old-1', 'o@x.test', 'ypay', 'ypay', 109, '\x01', '{"business_status": "osek_patur"}'),
 ('no keys, licensed on 109', 'old-2', 'o@x.test', 'ypay', 'ypay', 109, NULL, '{"business_status": "osek_murshe"}'),
 ('receipts through YPay, on 109', 'old-3', 'o@x.test', 'offline', 'ypay', 109, NULL, '{"business_status": "osek_patur"}'),
 ('not on YPay, already a receipt', 'old-4', 'o@x.test', 'offline', 'none', 108, NULL, '{}'),
 ('not on YPay, exempt', 'old-5', 'o@x.test', 'offline', 'none', 109, NULL, '{"business_status": "osek_patur"}');
UPDATE tenants SET ypay_document_type_settled = false;
SET session_replication_role = DEFAULT;
CREATE TABLE before_it AS SELECT id, ypay_document_type FROM tenants;
