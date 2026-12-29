-- Emails to studios: "Card payments" goes the day after a studio's first payment for its plan
-- (packages/shared/src/studioTips.ts), so the facts gain the day that payment went through.
-- Everything else in the function is as it was (20261229231000).
SET lock_timeout = '10s';

CREATE OR REPLACE FUNCTION private.studio_setup_facts(p_tenant_id UUID)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT jsonb_build_object(
    'skin', t.skin,
    'payment_flow', t.payment_flow,
    'teaches_classes', t.teaches_classes,
    'client_booking', t.client_booking,
    'first', t.setup_first,
    'skipped', to_jsonb(coalesce(t.setup_skipped, '{}')),
    'has_logo', coalesce(nullif(t.logo_url, ''), nullif(t.logo_dark_url, '')) IS NOT NULL,
    'clients', (SELECT count(*) FROM people x WHERE x.tenant_id = t.id),
    'money_imports', (SELECT count(*) FROM finance_import_batches x WHERE x.tenant_id = t.id AND x.undone_at IS NULL),
    'levels', (SELECT count(*) FROM categories x WHERE x.tenant_id = t.id),
    'seasons', (SELECT count(*) FROM seasons x WHERE x.tenant_id = t.id),
    'offerings', (SELECT count(*) FROM offerings x WHERE x.tenant_id = t.id AND x.status = 'active' AND x.offering_type <> 'shop'),
    'enrolments', (SELECT count(*) FROM engagements x WHERE x.tenant_id = t.id AND x.status <> 'shop'),
    'leads', (SELECT count(*) FROM leads x WHERE x.tenant_id = t.id),
    'quotes', (SELECT count(*) FROM quotes x WHERE x.tenant_id = t.id),
    'legal_published', t.legal_pages_published,
    'online_payments', t.payment_provider NOT IN ('offline', 'mock'),
    'pay_words', nullif(btrim(t.offline_payment_instructions), '') IS NOT NULL,
    'payments_connected', t.payment_provider_secret_enc IS NOT NULL,
    'plan_first_paid_at', (SELECT min(x.created_at) FROM platform_payments x WHERE x.tenant_id = t.id AND x.status = 'succeeded')
  )
    FROM tenants t
   WHERE t.id = p_tenant_id;
$$;
