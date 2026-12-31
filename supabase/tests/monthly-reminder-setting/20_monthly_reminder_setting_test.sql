-- The switch and the days of the monthly payment reminders (20261231113000): only days that work can
-- be saved (the limits in packages/shared/src/monthlyFees.ts), only the studio's own admin reads or
-- changes them, and each reminder has one place in the log. Fixture: client-portal seed; Photo is …01.
CREATE FUNCTION pg_temp.refused(p_what text, p_sql text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  BEGIN
    EXECUTE p_sql;
  EXCEPTION WHEN check_violation OR unique_violation OR insufficient_privilege THEN
    RAISE NOTICE 'ok  refused: %', p_what;
    RETURN;
  END;
  RAISE EXCEPTION 'FAIL accepted: %', p_what;
END $$;

SELECT set_config('request.jwt.claims', '{"sub":"b0000000-0000-4000-8000-00000000000e","role":"authenticated"}', false);
SELECT set_config('request.jwt.claim.sub', 'b0000000-0000-4000-8000-00000000000e', false);
SET ROLE authenticated;
INSERT INTO tenant_automatic_emails (tenant_id, email_key, enabled, month_days)
VALUES ('a0000000-0000-4000-8000-000000000001', 'monthly_reminder', true, '{7,20}');
SELECT pg_temp.refused('days ' || d, format('UPDATE public.tenant_automatic_emails SET month_days = %L WHERE email_key = ''monthly_reminder''', d))
FROM unnest(ARRAY['{2,15}', '{15,5}', '{5,9}', '{5,29}', '{21,28}', '{5}', '{5,15,20}', '{5,NULL}', '{}']) AS d;
-- Switching off keeps the days; the switch alone never writes them.
INSERT INTO tenant_automatic_emails (tenant_id, email_key, enabled)
VALUES ('a0000000-0000-4000-8000-000000000001', 'monthly_reminder', false)
ON CONFLICT (tenant_id, email_key) DO UPDATE SET enabled = EXCLUDED.enabled;
DO $$
BEGIN
  IF (SELECT month_days::text || enabled::text FROM tenant_automatic_emails WHERE email_key = 'monthly_reminder') <> '{7,20}false' THEN
    RAISE EXCEPTION 'FAIL the days were lost with the switch';
  END IF;
  RAISE NOTICE 'ok  the days stay when it is switched off';
END $$;
RESET ROLE;

INSERT INTO tenants (id, name, subdomain, contact_email) VALUES ('a0000000-0000-4000-8000-0000000000e1', 'Other', 'other-monthly', 'o@x.test');
SET ROLE authenticated;
SELECT pg_temp.refused('another studio''s setting',
  $q$INSERT INTO public.tenant_automatic_emails (tenant_id, email_key, enabled) VALUES ('a0000000-0000-4000-8000-0000000000e1', 'monthly_reminder', false)$q$);
RESET ROLE;

INSERT INTO notification_log (tenant_id, recipient_email, channel, template_name, status, variables)
VALUES ('a0000000-0000-4000-8000-000000000001', 'p@x.test', 'email', 'payment_reminder', 'pending', '{"dunning_key":"monthly_fee:e1:2027-02:first","monthly_fee_month":"2027-02"}');
SELECT pg_temp.refused('the same reminder a second time',
  $q$INSERT INTO public.notification_log (tenant_id, recipient_email, channel, template_name, status, variables)
     VALUES ('a0000000-0000-4000-8000-000000000001', 'p@x.test', 'email', 'payment_reminder', 'pending', '{"dunning_key":"monthly_fee:e1:2027-02:first","monthly_fee_month":"2027-02"}')$q$);
INSERT INTO notification_log (tenant_id, recipient_email, channel, template_name, status, variables)
VALUES ('a0000000-0000-4000-8000-000000000001', 'p@x.test', 'email', 'payment_reminder', 'pending', '{"dunning_key":"monthly_fee:e1:2027-02:second","monthly_fee_month":"2027-02"}'),
       ('a0000000-0000-4000-8000-000000000001', 'o@x.test', 'email', 'monthly_fee_notice', 'pending', '{"dunning_key":"monthly_fee:studio:2027-02:notice:a1","monthly_fee_month":"2027-02"}');
DO $$ BEGIN RAISE NOTICE 'ok  each reminder and the studio''s email have their own place'; END $$;
