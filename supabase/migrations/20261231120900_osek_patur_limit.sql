-- =============================================================================
-- How close a studio is to the yearly osek patur limit (owner, 31 Dec 2026): a warning in Finance
-- and on Home, and one email a year at 70%. The limit, the pace and when to warn are in
-- packages/shared/src/osekPatur.ts; the database only gives the money.
--
-- osek_patur_years          One row for a studio and a year, made when it is first needed:
--   elsewhere_minor           what the studio says it was paid that year outside OpalSwift
--   hidden_step               the warning it pressed "Hide for now" on
-- tenants.osek_patur_emails The studio's own switch for the email (Settings > Extra features, or
--                           the email's stop link).
-- platform_studio_email_sends keeps the email to once a year: its `tip` is 'osek_patur_<year>'.
--
-- No studio's data changes here.
-- =============================================================================
SET lock_timeout = '10s';

CREATE TABLE IF NOT EXISTS public.osek_patur_years (
  tenant_id       UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  year            INT  NOT NULL CHECK (year BETWEEN 2026 AND 2100),
  elsewhere_minor BIGINT NOT NULL DEFAULT 0 CHECK (elsewhere_minor BETWEEN 0 AND 10000000000),
  hidden_step     TEXT CHECK (hidden_step IN ('close', 'soon', 'over')),
  PRIMARY KEY (tenant_id, year)
);
COMMENT ON TABLE public.osek_patur_years IS
  'What a studio adds to its osek patur count for a year (money from elsewhere) and the warning it hid. Never a payment, a receipt or VAT.';

ALTER TABLE public.osek_patur_years ENABLE ROW LEVEL SECURITY;
CREATE POLICY osek_patur_years_super_admin ON public.osek_patur_years
  FOR ALL USING ((SELECT is_super_admin())) WITH CHECK ((SELECT is_super_admin()));
CREATE POLICY osek_patur_years_admin ON public.osek_patur_years
  FOR ALL
  USING (
    tenant_id = (SELECT get_my_tenant_id())
    AND EXISTS (SELECT 1 FROM user_profiles WHERE id = (SELECT auth.uid()) AND 'tenant_admin' = ANY(role))
  )
  WITH CHECK (
    tenant_id = (SELECT get_my_tenant_id())
    AND EXISTS (SELECT 1 FROM user_profiles WHERE id = (SELECT auth.uid()) AND 'tenant_admin' = ANY(role))
  );
REVOKE ALL ON public.osek_patur_years FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.osek_patur_years TO authenticated;
GRANT ALL ON public.osek_patur_years TO service_role;

ALTER TABLE public.tenants
  ADD COLUMN IF NOT EXISTS osek_patur_emails BOOLEAN NOT NULL DEFAULT true;
COMMENT ON COLUMN public.tenants.osek_patur_emails IS
  'The studio gets the email at 70% of the osek patur limit. Changed through set_osek_patur_emails or the email''s stop link.';
GRANT SELECT (osek_patur_emails) ON TABLE public.tenants TO authenticated;

-- The studio's year so far: received in each month up to today, by the one income sum.
CREATE OR REPLACE FUNCTION private.osek_patur_year(p_tenant_id UUID)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT jsonb_build_object(
    'today', d.today,
    'status', t.legal_profile ->> 'business_status',
    'currency', t.currency,
    'months', (
      SELECT jsonb_agg(
               public.studio_paid_between(t.id, m::date, LEAST((m + interval '1 month' - interval '1 day')::date, d.today))
               ORDER BY m)
        FROM generate_series(date_trunc('year', d.today::timestamp), d.today::timestamp, interval '1 month') m
    ),
    'elsewhere_minor', coalesce(y.elsewhere_minor, 0),
    'hidden_step', y.hidden_step
  )
    FROM tenants t
    CROSS JOIN (SELECT (now() AT TIME ZONE 'Asia/Jerusalem')::date AS today) d
    LEFT JOIN osek_patur_years y ON y.tenant_id = t.id AND y.year = extract(year FROM d.today)::int
   WHERE t.id = p_tenant_id;
$$;
REVOKE ALL ON FUNCTION private.osek_patur_year(UUID) FROM PUBLIC, anon, authenticated;

-- For Finance and Home: the studio's own admin.
CREATE OR REPLACE FUNCTION public.get_osek_patur_year(p_tenant_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM private.assert_studio_admin(p_tenant_id);
  RETURN private.osek_patur_year(p_tenant_id);
END;
$$;
REVOKE ALL ON FUNCTION public.get_osek_patur_year(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_osek_patur_year(UUID) TO authenticated;

-- For the hourly job: the studios this can matter to (osek patur, in shekels, email on, not
-- emailed this year). Who the email goes to comes from studio_email_facts.
CREATE OR REPLACE FUNCTION public.osek_patur_email_facts()
RETURNS TABLE (tenant_id UUID, facts JSONB)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT t.id, private.osek_patur_year(t.id)
    FROM tenants t
   WHERE t.legal_profile ->> 'business_status' = 'osek_patur'
     AND t.currency = 'ILS'
     AND t.osek_patur_emails
     AND NOT EXISTS (
       SELECT 1 FROM platform_studio_email_sends e
        WHERE e.tenant_id = t.id
          AND e.tip = 'osek_patur_' || extract(year FROM (now() AT TIME ZONE 'Asia/Jerusalem'))::int);
$$;
REVOKE ALL ON FUNCTION public.osek_patur_email_facts() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.osek_patur_email_facts() TO service_role;

-- Settings > Extra features, "Emails about the osek patur limit": the studio's own admin, audited.
CREATE OR REPLACE FUNCTION public.set_osek_patur_emails(p_tenant_id UUID, p_on BOOLEAN)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_was BOOLEAN;
BEGIN
  PERFORM private.assert_studio_admin(p_tenant_id);

  SELECT osek_patur_emails INTO v_was FROM tenants WHERE id = p_tenant_id;
  UPDATE tenants SET osek_patur_emails = p_on WHERE id = p_tenant_id;

  IF v_was IS DISTINCT FROM p_on THEN
    INSERT INTO audit_log (tenant_id, actor_id, action, entity_type, entity_id, before_state, after_state)
    VALUES (p_tenant_id, auth.uid(), 'UPDATE', 'osek_patur_emails', p_tenant_id,
            jsonb_build_object('osek_patur_emails', v_was),
            jsonb_build_object('osek_patur_emails', p_on));
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.set_osek_patur_emails(UUID, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_osek_patur_emails(UUID, BOOLEAN) TO authenticated;
