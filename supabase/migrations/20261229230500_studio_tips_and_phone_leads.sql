-- =============================================================================
-- 1. Enquiries with a phone number and no email (owner, 29 Dec 2026).
-- The enquiry form takes a phone number or an email. A repeat enquiry used to be matched by email
-- only; find_lead_by_phone finds the same person again when they leave no email.
--
-- 2. Short how-to emails from OpalSwift to its studios (owner, 29 Dec 2026).
-- platform_studio_emails       What the owner changed in Platform > Emails to studios. An email with
--                              no row uses the defaults in packages/shared/src/studioTips.ts.
-- platform_studio_email_sends  Each email sent, once per studio.
-- tenants.studio_tips          The studio's own switch (Settings > Features, or the email's stop link).
-- The hourly run-idea-steps job sends them (_shared/studio-tips.ts).
--
-- No studio's data changes here.
-- =============================================================================
SET lock_timeout = '10s';

-- ── 1. A lead by phone number ────────────────────────────────────────────────
CREATE INDEX IF NOT EXISTS leads_tenant_phone_key ON public.leads (tenant_id, lead_phone_key(phone))
  WHERE phone IS NOT NULL;

-- The newest lead with this phone number (lead_phone_key: the last 9 digits, so 050…, 972… and
-- +972… are the same) and this name. The name too, because families share a number.
CREATE OR REPLACE FUNCTION public.find_lead_by_phone(p_tenant_id UUID, p_phone TEXT, p_name TEXT)
RETURNS UUID
LANGUAGE sql
STABLE
SET search_path = public
AS $$
  SELECT l.id
    FROM leads l
   WHERE l.tenant_id = p_tenant_id
     AND l.phone IS NOT NULL
     AND lead_phone_key(l.phone) = lead_phone_key(p_phone)
     AND lower(regexp_replace(btrim(l.name), '\s+', ' ', 'g')) = lower(regexp_replace(btrim(p_name), '\s+', ' ', 'g'))
   ORDER BY l.created_at DESC
   LIMIT 1;
$$;
REVOKE ALL ON FUNCTION public.find_lead_by_phone(UUID, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.find_lead_by_phone(UUID, TEXT, TEXT) TO service_role;

-- ── 2. Emails to studios ─────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.platform_studio_emails (
  tip        TEXT PRIMARY KEY CHECK (tip ~ '^[a-z_]{2,40}$'),
  enabled    BOOLEAN NOT NULL,
  send_days  INT NOT NULL CHECK (send_days BETWEEN 0 AND 60),
  send_hour  INT NOT NULL CHECK (send_hour BETWEEN 7 AND 20),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
COMMENT ON TABLE public.platform_studio_emails IS
  'Platform > Emails to studios: what the owner changed for each how-to email. No row: the defaults in studioTips.ts.';

CREATE TABLE IF NOT EXISTS public.platform_studio_email_sends (
  tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  tip       TEXT NOT NULL,
  sent_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- 'sending' is written before the email goes; one that stays there may or may not have gone.
  outcome   TEXT NOT NULL DEFAULT 'sending' CHECK (outcome IN ('sending', 'sent', 'bounced', 'unknown')),
  PRIMARY KEY (tenant_id, tip)
);
COMMENT ON TABLE public.platform_studio_email_sends IS
  'How-to emails OpalSwift sent a studio. The primary key is what stops a second send.';

ALTER TABLE public.platform_studio_emails      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.platform_studio_email_sends ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.platform_studio_emails, public.platform_studio_email_sends FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.platform_studio_emails, public.platform_studio_email_sends TO service_role;

ALTER TABLE public.tenants
  ADD COLUMN IF NOT EXISTS studio_tips BOOLEAN NOT NULL DEFAULT true;
COMMENT ON COLUMN public.tenants.studio_tips IS
  'The studio gets OpalSwift''s short how-to emails. Changed through set_studio_tips or the email''s stop link.';
GRANT SELECT (studio_tips) ON TABLE public.tenants TO authenticated;

-- Settings > Features, "Tips from OpalSwift by email": the studio's own admin, audited.
CREATE OR REPLACE FUNCTION public.set_studio_tips(p_tenant_id UUID, p_on BOOLEAN)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_was BOOLEAN;
BEGIN
  PERFORM private.assert_studio_admin(p_tenant_id);

  SELECT studio_tips INTO v_was FROM tenants WHERE id = p_tenant_id;
  UPDATE tenants SET studio_tips = p_on WHERE id = p_tenant_id;

  IF v_was IS DISTINCT FROM p_on THEN
    INSERT INTO audit_log (tenant_id, actor_id, action, entity_type, entity_id, before_state, after_state)
    VALUES (p_tenant_id, auth.uid(), 'UPDATE', 'studio_tips', p_tenant_id,
            jsonb_build_object('studio_tips', v_was),
            jsonb_build_object('studio_tips', p_on));
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.set_studio_tips(UUID, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_studio_tips(UUID, BOOLEAN) TO authenticated;

-- What decides who gets which email and when, one row per studio (OpalSwift's own left out). Only
-- counts and yes/no facts about the studio: no client's details are read out.
--   admin_*      the studio's own first admin (never OpalSwift support or the platform owner)
--   is_open      not cancelled, and its free trial or plan is running (trialAccess in platformPlan.ts)
--   shared_lead  an enquiry already came through a link shared somewhere (a web form lead carries
--                the language the form was in; a lead typed in by hand doesn't)
CREATE OR REPLACE FUNCTION private.studio_email_rows()
RETURNS TABLE (
  tenant_id UUID, name TEXT, subdomain TEXT, custom_domain TEXT, joined_at TIMESTAMPTZ,
  admin_email TEXT, admin_name TEXT, language TEXT, tips_on BOOLEAN, is_open BOOLEAN,
  shared_lead BOOLEAN, sent JSONB, not_delivered JSONB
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
         coalesce((SELECT jsonb_object_agg(e.tip, e.outcome) FROM platform_studio_email_sends e WHERE e.tenant_id = t.id AND e.outcome <> 'sent'), '{}'::jsonb)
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

-- For the hourly job.
CREATE OR REPLACE FUNCTION public.studio_email_facts()
RETURNS TABLE (
  tenant_id UUID, name TEXT, subdomain TEXT, custom_domain TEXT, joined_at TIMESTAMPTZ,
  admin_email TEXT, admin_name TEXT, language TEXT, tips_on BOOLEAN, is_open BOOLEAN,
  shared_lead BOOLEAN, sent JSONB, not_delivered JSONB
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

-- Platform > Emails to studios: the owner's changes, and what each studio got or gets next.
CREATE OR REPLACE FUNCTION public.platform_studio_emails()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM private.platform_owner_only();
  RETURN jsonb_build_object(
    'settings', coalesce((
      SELECT jsonb_agg(jsonb_build_object('tip', e.tip, 'enabled', e.enabled, 'send_days', e.send_days, 'send_hour', e.send_hour))
        FROM platform_studio_emails e), '[]'::jsonb),
    'studios', coalesce((SELECT jsonb_agg(to_jsonb(f)) FROM private.studio_email_rows() f), '[]'::jsonb)
  );
END;
$$;
REVOKE ALL ON FUNCTION public.platform_studio_emails() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.platform_studio_emails() TO authenticated;

CREATE OR REPLACE FUNCTION public.save_platform_studio_email(p_tip TEXT, p_enabled BOOLEAN, p_days INT, p_hour INT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM private.platform_owner_only();
  INSERT INTO platform_studio_emails (tip, enabled, send_days, send_hour)
  VALUES (p_tip, p_enabled, p_days, p_hour)
  ON CONFLICT (tip) DO UPDATE
    SET enabled = excluded.enabled, send_days = excluded.send_days, send_hour = excluded.send_hour, updated_at = now();
END;
$$;
REVOKE ALL ON FUNCTION public.save_platform_studio_email(TEXT, BOOLEAN, INT, INT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_platform_studio_email(TEXT, BOOLEAN, INT, INT) TO authenticated;
