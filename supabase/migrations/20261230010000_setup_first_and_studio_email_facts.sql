-- =============================================================================
-- 1. The setup guide's choices, kept on the studio (owner, 29 Dec 2026).
-- tenants.setup_first    The answer to "What would help you most first?" (packages/shared/src/
--                        setupChecklist.ts SETUP_FIRST), or 'not_now'. NULL: not answered.
-- tenants.setup_skipped  Steps the studio skipped. They used to be in one browser only, so another
--                        device, and OpalSwift's emails, didn't know. NULL: none saved yet.
--
-- 2. What the next emails to studios need to know (studioTips.ts): studio_email_facts gets `setup`,
-- the same counts the setup guide ticks itself from. Counts and yes/no only.
--
-- No studio's data changes here.
-- =============================================================================
SET lock_timeout = '10s';

ALTER TABLE public.tenants
  ADD COLUMN IF NOT EXISTS setup_first TEXT
    CONSTRAINT tenants_setup_first_check CHECK (setup_first IN ('clients', 'leads', 'paid', 'quotes', 'signups', 'bookings', 'not_now')),
  ADD COLUMN IF NOT EXISTS setup_skipped TEXT[]
    CONSTRAINT tenants_setup_skipped_check CHECK (cardinality(setup_skipped) <= 30);
COMMENT ON COLUMN public.tenants.setup_first IS
  '"What would help you most first?" in the setup guide. Changed through set_setup_first.';
COMMENT ON COLUMN public.tenants.setup_skipped IS
  'Setup guide steps the studio skipped. NULL: none saved yet. Changed through set_setup_step_skipped.';
GRANT SELECT (setup_first, setup_skipped) ON TABLE public.tenants TO authenticated;

CREATE OR REPLACE FUNCTION public.set_setup_first(p_tenant_id UUID, p_first TEXT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM private.assert_studio_admin(p_tenant_id);
  UPDATE tenants SET setup_first = p_first WHERE id = p_tenant_id;
END;
$$;
REVOKE ALL ON FUNCTION public.set_setup_first(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_setup_first(UUID, TEXT) TO authenticated;

-- One step at a time, so two devices (or two quick taps) never undo each other.
CREATE OR REPLACE FUNCTION public.set_setup_step_skipped(p_tenant_id UUID, p_step TEXT, p_skipped BOOLEAN)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM private.assert_studio_admin(p_tenant_id);
  IF p_step IS NULL OR p_step !~ '^[a-z_]{2,40}$' OR p_skipped IS NULL THEN
    RAISE EXCEPTION 'Unknown setup step' USING ERRCODE = 'check_violation';
  END IF;
  UPDATE tenants
     SET setup_skipped = array_remove(coalesce(setup_skipped, '{}'), p_step) || CASE WHEN p_skipped THEN ARRAY[p_step] ELSE '{}' END
   WHERE id = p_tenant_id;
END;
$$;
REVOKE ALL ON FUNCTION public.set_setup_step_skipped(UUID, TEXT, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_setup_step_skipped(UUID, TEXT, BOOLEAN) TO authenticated;

-- ── What the emails need to know ─────────────────────────────────────────────
-- The setup guide's own facts (useSetupFacts in the app), for one studio. The studio shop's hidden
-- class and orders don't count, as in the app.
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
    'payments_connected', t.payment_provider_secret_enc IS NOT NULL
  )
    FROM tenants t
   WHERE t.id = p_tenant_id;
$$;
REVOKE ALL ON FUNCTION private.studio_setup_facts(UUID) FROM PUBLIC, anon, authenticated;

-- A new column needs the functions made again.
DROP FUNCTION public.studio_email_facts();
DROP FUNCTION private.studio_email_rows();

CREATE FUNCTION private.studio_email_rows()
RETURNS TABLE (
  tenant_id UUID, name TEXT, subdomain TEXT, custom_domain TEXT, joined_at TIMESTAMPTZ,
  admin_email TEXT, admin_name TEXT, language TEXT, tips_on BOOLEAN, is_open BOOLEAN,
  shared_lead BOOLEAN, sent JSONB, not_delivered JSONB, setup JSONB
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT t.id, t.name, t.subdomain, t.custom_domain, t.created_at,
         a.email, a.name, coalesce(a.language, t.language_default), t.studio_tips,
         t.sub_status IS DISTINCT FROM 'canceled' AND CASE
           WHEN t.trial_ends_at > now() THEN true
           WHEN p.last_day IS NOT NULL THEN false
           WHEN t.trial_ends_at IS NULL THEN true
           ELSE EXISTS (SELECT 1 FROM studio_subscriptions s WHERE s.tenant_id = t.id AND s.card_token_enc IS NOT NULL)
         END,
         EXISTS (
           SELECT 1 FROM leads l
            WHERE l.tenant_id = t.id
              AND l.language IS NOT NULL
              AND l.channel IN ('email', 'whatsapp', 'linkedin', 'instagram', 'facebook', 'google', 'sms', 'flyer')
         ),
         coalesce((SELECT jsonb_object_agg(e.tip, e.sent_at) FROM platform_studio_email_sends e WHERE e.tenant_id = t.id), '{}'::jsonb),
         coalesce((SELECT jsonb_object_agg(e.tip, e.outcome) FROM platform_studio_email_sends e WHERE e.tenant_id = t.id AND e.outcome <> 'sent'), '{}'::jsonb),
         private.studio_setup_facts(t.id)
    FROM tenants t
    CROSS JOIN LATERAL (SELECT private.studio_plan_ended_on(t.id) AS last_day) p
    LEFT JOIN LATERAL (
      SELECT u.email, u.language,
             (SELECT pe.name FROM people pe WHERE pe.tenant_id = t.id AND pe.user_profile_id = u.id ORDER BY pe.created_at LIMIT 1) AS name
        FROM user_profiles u
       WHERE u.tenant_id = t.id
         AND 'tenant_admin' = ANY(u.role)
         AND NOT ('super_admin' = ANY(u.role))
         AND NOT u.is_platform_support
         AND nullif(btrim(u.email), '') IS NOT NULL
       ORDER BY u.created_at, u.id
       LIMIT 1
    ) a ON true
   WHERE t.id IS DISTINCT FROM private.platform_hq_tenant()
   ORDER BY t.created_at DESC;
$$;
REVOKE ALL ON FUNCTION private.studio_email_rows() FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.studio_email_facts()
RETURNS TABLE (
  tenant_id UUID, name TEXT, subdomain TEXT, custom_domain TEXT, joined_at TIMESTAMPTZ,
  admin_email TEXT, admin_name TEXT, language TEXT, tips_on BOOLEAN, is_open BOOLEAN,
  shared_lead BOOLEAN, sent JSONB, not_delivered JSONB, setup JSONB
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT * FROM private.studio_email_rows();
$$;
REVOKE ALL ON FUNCTION public.studio_email_facts() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.studio_email_facts() TO service_role;
