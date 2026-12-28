-- "Use your own AI assistant" (owner yes, 28 Dec 2026): a private, read-only link a studio admin
-- makes on the Finance page for ChatGPT, Claude or Grok. See packages/shared/src/agentLink.ts.
--
-- * agent_links: one row per link. Only the SHA-256 of the key is kept; the key itself is shown
--   once, when the link is made. Studio admins read their own studio's links (never the hash).
-- * create_agent_link / switch_off_agent_link: studio admins only.
-- * use_agent_link: the owed Edge Function (service role) finds a switched-on link by its key's
--   hash and counts the read against the studio's day (Israel time), all links together.
-- * finance_summary_for_tenant: the money summary rule, now written once and used by both
--   get_finance_summary (the Finance page, signed in) and the assistant link (service role).
--
-- ADDITIVE MIGRATION: one table, three new functions, one function rebuilt on a new helper.

CREATE TABLE IF NOT EXISTS agent_links (
  id             UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      UUID        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name           TEXT        NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 60),
  key_hash       TEXT        NOT NULL UNIQUE,
  show_names     BOOLEAN     NOT NULL DEFAULT false,
  created_by     UUID        REFERENCES user_profiles(id) ON DELETE SET NULL,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  switched_off_at TIMESTAMPTZ,
  last_used_at   TIMESTAMPTZ,
  -- Reads counted on the studio's day (Israel time), for every link of the studio together.
  reads_day      DATE,
  reads_count    INTEGER     NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS agent_links_tenant ON agent_links (tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS agent_links_created_by ON agent_links (created_by);
COMMENT ON TABLE agent_links IS
  'Private read-only Finance links a studio admin made for their own AI assistant. Only the SHA-256 of each key is kept.';

ALTER TABLE agent_links ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS agent_links_admin_read ON agent_links;
CREATE POLICY agent_links_admin_read ON agent_links FOR SELECT
  USING (tenant_id = (SELECT get_my_tenant_id()) AND (SELECT is_my_studio_admin()));
-- The hash never leaves the database to the browser: admins read every other column.
REVOKE ALL ON TABLE agent_links FROM anon, authenticated;
GRANT SELECT (id, tenant_id, name, show_names, created_at, switched_off_at, last_used_at, reads_day, reads_count)
  ON TABLE agent_links TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE agent_links TO service_role;

-- ---------------------------------------------------------------------------------------------
-- Make a link: returns its id and the key, which is never shown again.
CREATE OR REPLACE FUNCTION public.create_agent_link(p_name TEXT, p_show_names BOOLEAN DEFAULT false)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'extensions' AS $$
DECLARE
  v_tenant UUID := get_my_tenant_id();
  v_name   TEXT := btrim(COALESCE(p_name, ''));
  v_key    TEXT;
  v_id     UUID;
BEGIN
  IF v_tenant IS NULL OR NOT is_my_studio_admin() THEN
    RAISE EXCEPTION 'agent_link: access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF char_length(v_name) NOT BETWEEN 1 AND 60 THEN
    RAISE EXCEPTION 'agent_link: name' USING ERRCODE = 'check_violation';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('agent_link:' || v_tenant::text));
  IF (SELECT count(*) FROM agent_links WHERE tenant_id = v_tenant AND switched_off_at IS NULL) >= 10 THEN
    RAISE EXCEPTION 'agent_link: too many' USING ERRCODE = 'check_violation';
  END IF;
  v_key := 'osk_' || encode(gen_random_bytes(24), 'hex');
  INSERT INTO agent_links (tenant_id, name, key_hash, show_names, created_by)
  VALUES (v_tenant, v_name, encode(sha256(convert_to(v_key, 'UTF8')), 'hex'), COALESCE(p_show_names, false), auth.uid())
  RETURNING id INTO v_id;
  RETURN jsonb_build_object('id', v_id, 'key', v_key);
END;
$$;
REVOKE ALL ON FUNCTION public.create_agent_link(TEXT, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_agent_link(TEXT, BOOLEAN) TO authenticated;

-- Switch a link off for good (a new link can be made at any time).
CREATE OR REPLACE FUNCTION public.switch_off_agent_link(p_id UUID)
RETURNS BOOLEAN LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
  v_tenant UUID := get_my_tenant_id();
BEGIN
  IF v_tenant IS NULL OR NOT is_my_studio_admin() THEN
    RAISE EXCEPTION 'agent_link: access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  UPDATE agent_links SET switched_off_at = now()
   WHERE id = p_id AND tenant_id = v_tenant AND switched_off_at IS NULL;
  RETURN FOUND;
END;
$$;
REVOKE ALL ON FUNCTION public.switch_off_agent_link(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.switch_off_agent_link(UUID) TO authenticated;

-- ---------------------------------------------------------------------------------------------
-- The owed Edge Function's way in: a switched-on link by its key's hash, with the read counted.
-- allowed = false once the studio has used p_daily_limit reads today (Israel time).
CREATE OR REPLACE FUNCTION public.use_agent_link(p_key_hash TEXT, p_daily_limit INTEGER)
RETURNS TABLE (link_id UUID, tenant_id UUID, show_names BOOLEAN, allowed BOOLEAN)
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
  v_link   agent_links%ROWTYPE;
  v_today  DATE := (now() AT TIME ZONE 'Asia/Jerusalem')::date;
  v_used   INTEGER;
BEGIN
  SELECT * INTO v_link FROM agent_links l WHERE l.key_hash = p_key_hash AND l.switched_off_at IS NULL;
  IF NOT FOUND THEN
    RETURN;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('agent_link_reads:' || v_link.tenant_id::text));
  SELECT COALESCE(sum(l.reads_count) FILTER (WHERE l.reads_day = v_today), 0) INTO v_used
    FROM agent_links l WHERE l.tenant_id = v_link.tenant_id;
  IF v_used >= p_daily_limit THEN
    RETURN QUERY SELECT v_link.id, v_link.tenant_id, v_link.show_names, false;
    RETURN;
  END IF;
  UPDATE agent_links l
     SET reads_count = CASE WHEN l.reads_day = v_today THEN l.reads_count + 1 ELSE 1 END,
         reads_day = v_today,
         last_used_at = now()
   WHERE l.id = v_link.id;
  RETURN QUERY SELECT v_link.id, v_link.tenant_id, v_link.show_names, true;
END;
$$;
REVOKE ALL ON FUNCTION public.use_agent_link(TEXT, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.use_agent_link(TEXT, INTEGER) TO service_role;

-- ---------------------------------------------------------------------------------------------
-- The money summary rule, once. Payments count on the studio's day (Israel time).
CREATE OR REPLACE FUNCTION public.finance_summary_for_tenant(
  p_tenant_id  UUID,
  p_start_date DATE,
  p_end_date   DATE
)
RETURNS TABLE (
  net_revenue_minor        BIGINT,
  payment_count            BIGINT,
  outstanding_engagements  BIGINT,
  failed_payments_7d       BIGINT,
  net_expenses_minor       BIGINT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_season_id UUID;
BEGIN
  IF p_end_date < p_start_date THEN
    RAISE EXCEPTION 'Invalid date range';
  END IF;

  SELECT id INTO v_season_id
  FROM seasons
  WHERE tenant_id = p_tenant_id AND status = 'active'
  LIMIT 1;

  RETURN QUERY
  SELECT
    (COALESCE((
      SELECT SUM(total_amount_minor)
      FROM payments
      WHERE tenant_id = p_tenant_id
        AND status IN ('succeeded', 'partially_refunded')
        AND paid_at IS NOT NULL
        AND (paid_at AT TIME ZONE 'Asia/Jerusalem')::date BETWEEN p_start_date AND p_end_date
    ), 0) + COALESCE((
      SELECT SUM(amount_minor)
      FROM imported_income
      WHERE tenant_id = p_tenant_id
        -- Once a receipt is sent the row is a payment, counted above.
        AND payment_id IS NULL
        AND income_date BETWEEN p_start_date AND p_end_date
    ), 0))::bigint,
    COALESCE((
      SELECT COUNT(*)::bigint
      FROM payments
      WHERE tenant_id = p_tenant_id
        AND status = 'succeeded'
        AND charge_type IN ('initial', 'renewal')
        AND paid_at IS NOT NULL
        AND (paid_at AT TIME ZONE 'Asia/Jerusalem')::date BETWEEN p_start_date AND p_end_date
    ), 0)::bigint,
    COALESCE((
      SELECT COUNT(*)::bigint
      FROM engagements
      WHERE tenant_id = p_tenant_id
        AND status = 'pending_payment'
        AND season_id IS NOT DISTINCT FROM v_season_id
    ), 0)::bigint,
    COALESCE((
      SELECT COUNT(*)::bigint
      FROM payments
      WHERE tenant_id = p_tenant_id
        AND status = 'failed'
        AND created_at >= (now() - interval '7 days')
    ), 0)::bigint,
    COALESCE((
      SELECT SUM(total_amount_minor)
      FROM expenses
      WHERE tenant_id = p_tenant_id
        AND expense_date BETWEEN p_start_date AND p_end_date
    ), 0)::bigint;
END;
$$;
REVOKE ALL ON FUNCTION public.finance_summary_for_tenant(UUID, DATE, DATE) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.finance_summary_for_tenant(UUID, DATE, DATE) TO service_role;

-- The Finance page: the signed-in studio admin's own studio, by the same rule.
CREATE OR REPLACE FUNCTION public.get_finance_summary(
  p_start_date DATE,
  p_end_date   DATE
)
RETURNS TABLE (
  net_revenue_minor        BIGINT,
  payment_count            BIGINT,
  outstanding_engagements  BIGINT,
  failed_payments_7d       BIGINT,
  net_expenses_minor       BIGINT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tenant_id UUID;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM user_profiles
    WHERE id = auth.uid()
      AND ('tenant_admin' = ANY(role) OR 'super_admin' = ANY(role))
  ) THEN
    RAISE EXCEPTION 'Forbidden';
  END IF;

  v_tenant_id := get_my_tenant_id();
  IF v_tenant_id IS NULL THEN
    RAISE EXCEPTION 'Tenant not found';
  END IF;

  RETURN QUERY SELECT * FROM finance_summary_for_tenant(v_tenant_id, p_start_date, p_end_date);
END;
$$;
REVOKE ALL ON FUNCTION public.get_finance_summary(DATE, DATE) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_finance_summary(DATE, DATE) TO authenticated;
