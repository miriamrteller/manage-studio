-- =============================================================================
-- Home "Your studio this week" (owner, 17 Dec 2026): a daily read for every
-- studio that fills the figures on the admin Home page.
--
--   studio_daily_stats          one row per studio per Israel day (figures as jsonb)
--   compute_studio_stats(t, d)  the figures for one studio, as of now
--   refresh_studio_daily_stats  every studio's row for today (pg_cron, 04:00 UTC =
--                               06:00 Israel in winter, 07:00 in summer)
--   get_studio_week_glance()    Home: today's row (made on first open if the
--                               morning run hasn't reached this studio yet) and
--                               the row from 7 days earlier, for "on last week"
--
-- Figures (Israel dates; "this week" = the last 7 days including today):
--   students_enrolled      people with a live class enrolment in an active season
--   new_enrolments_7d      class enrolments made this week (not cancelled)
--   new_leads_7d           enquiries received this week
--   leads_joined_month     enquiries that became clients this month
--   bookings_next_7d       shoots / appointments booked in the next 7 days
--   paid_month_minor       paid this month (same sum as Finance: payments + imported income)
--   paid_last_month_minor  the same for the whole of last month
--
-- ADDITIVE: new table and functions only; reads existing data, changes none.
-- The table has RLS on and no policies: only the definer functions read it.
-- =============================================================================

CREATE TABLE studio_daily_stats (
  tenant_id   UUID        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  stat_date   DATE        NOT NULL,
  stats       JSONB       NOT NULL,
  computed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, stat_date)
);

ALTER TABLE studio_daily_stats ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON studio_daily_stats FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON studio_daily_stats TO service_role;

COMMENT ON TABLE studio_daily_stats IS
  'Daily figures per studio for the admin Home "Your studio this week" section. Filled by refresh_studio_daily_stats (pg_cron) and on first Home open of the day. Read only through get_studio_week_glance.';

-- ── The figures for one studio ───────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.compute_studio_stats(p_tenant_id UUID, p_day DATE)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  tz            CONSTANT TEXT := 'Asia/Jerusalem';
  v_week_start  DATE := p_day - 6;
  v_month_start DATE := date_trunc('month', p_day)::date;
  v_last_month  DATE := (date_trunc('month', p_day) - interval '1 month')::date;
  v_currency    TEXT;
BEGIN
  SELECT currency INTO v_currency FROM tenants WHERE id = p_tenant_id;

  RETURN jsonb_build_object(
    'currency', COALESCE(v_currency, 'ILS'),

    'students_enrolled', (
      SELECT COUNT(DISTINCT e.person_id)
      FROM engagements e
      JOIN offerings o ON o.id = e.offering_id
      JOIN seasons s ON s.id = e.season_id
      WHERE e.tenant_id = p_tenant_id
        AND o.offering_type = 'class'
        AND s.status = 'active'
        AND e.status IN ('active', 'pending_payment', 'pending_waiver', 'admin_review', 'pending_offer')),

    'new_enrolments_7d', (
      SELECT COUNT(*)
      FROM engagements e
      JOIN offerings o ON o.id = e.offering_id
      WHERE e.tenant_id = p_tenant_id
        AND o.offering_type = 'class'
        AND e.status NOT IN ('cancelled', 'withdrawn', 'shop')
        AND (e.created_at AT TIME ZONE tz)::date BETWEEN v_week_start AND p_day),

    'new_leads_7d', (
      SELECT COUNT(*)
      FROM leads l
      WHERE l.tenant_id = p_tenant_id
        AND (l.created_at AT TIME ZONE tz)::date BETWEEN v_week_start AND p_day),

    'leads_joined_month', (
      SELECT COUNT(*)
      FROM leads l
      WHERE l.tenant_id = p_tenant_id
        AND l.converted_at IS NOT NULL
        AND (l.converted_at AT TIME ZONE tz)::date BETWEEN v_month_start AND p_day),

    'bookings_next_7d', (
      SELECT COUNT(*)
      FROM engagements e
      JOIN offerings o ON o.id = e.offering_id
      WHERE e.tenant_id = p_tenant_id
        AND o.offering_type = 'appointment'
        AND e.status NOT IN ('cancelled', 'withdrawn', 'shop')
        AND e.booked_starts_at >= now()
        AND e.booked_starts_at < now() + interval '7 days'),

    'paid_month_minor', public.studio_paid_between(p_tenant_id, v_month_start, p_day),
    'paid_last_month_minor', public.studio_paid_between(p_tenant_id, v_last_month, v_month_start - 1)
  );
END;
$$;

-- Same money sum as get_finance_summary's net revenue, for any studio (no caller check:
-- internal, only the definer functions above and below call it).
CREATE OR REPLACE FUNCTION public.studio_paid_between(p_tenant_id UUID, p_from DATE, p_to DATE)
RETURNS BIGINT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT (
    COALESCE((
      SELECT SUM(total_amount_minor)
      FROM payments
      WHERE tenant_id = p_tenant_id
        AND status IN ('succeeded', 'partially_refunded')
        AND paid_at IS NOT NULL
        AND (paid_at AT TIME ZONE 'Asia/Jerusalem')::date BETWEEN p_from AND p_to
    ), 0) + COALESCE((
      SELECT SUM(amount_minor)
      FROM imported_income
      WHERE tenant_id = p_tenant_id
        AND payment_id IS NULL
        AND income_date BETWEEN p_from AND p_to
    ), 0)
  )::bigint
$$;

-- ── Every studio's row for today (the daily read) ───────────────────────────
CREATE OR REPLACE FUNCTION public.refresh_studio_daily_stats()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_today DATE := (now() AT TIME ZONE 'Asia/Jerusalem')::date;
  v_count INTEGER := 0;
  t       RECORD;
BEGIN
  FOR t IN SELECT id FROM tenants LOOP
    BEGIN
      INSERT INTO studio_daily_stats (tenant_id, stat_date, stats, computed_at)
      VALUES (t.id, v_today, public.compute_studio_stats(t.id, v_today), now())
      ON CONFLICT (tenant_id, stat_date)
        DO UPDATE SET stats = EXCLUDED.stats, computed_at = EXCLUDED.computed_at;
      v_count := v_count + 1;
    EXCEPTION WHEN OTHERS THEN
      -- One studio's bad data never stops the others.
      RAISE WARNING 'refresh_studio_daily_stats: studio % skipped: %', t.id, SQLERRM;
    END;
  END LOOP;

  -- Keep a little over a year (enough for "same time last year" later).
  DELETE FROM studio_daily_stats WHERE stat_date < v_today - 400;
  RETURN v_count;
END;
$$;

-- ── Home ─────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.get_studio_week_glance()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tenant_id UUID := get_my_tenant_id();
  v_today     DATE := (now() AT TIME ZONE 'Asia/Jerusalem')::date;
  v_row       studio_daily_stats;
  v_week_ago  JSONB;
BEGIN
  IF v_tenant_id IS NULL THEN
    RAISE EXCEPTION 'Tenant not found';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM user_profiles
    WHERE id = auth.uid()
      AND ('tenant_admin' = ANY(role) OR 'super_admin' = ANY(role))
  ) THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_row FROM studio_daily_stats WHERE tenant_id = v_tenant_id AND stat_date = v_today;
  IF NOT FOUND THEN
    -- The morning run hasn't reached this studio yet (new studio, or before 06:00).
    INSERT INTO studio_daily_stats (tenant_id, stat_date, stats, computed_at)
    VALUES (v_tenant_id, v_today, public.compute_studio_stats(v_tenant_id, v_today), now())
    ON CONFLICT (tenant_id, stat_date) DO NOTHING;
    SELECT * INTO v_row FROM studio_daily_stats WHERE tenant_id = v_tenant_id AND stat_date = v_today;
  END IF;

  SELECT stats INTO v_week_ago
  FROM studio_daily_stats
  WHERE tenant_id = v_tenant_id AND stat_date = v_today - 7;

  RETURN jsonb_build_object(
    'stat_date',   v_row.stat_date,
    'computed_at', v_row.computed_at,
    'today',       v_row.stats,
    'week_ago',    v_week_ago
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.compute_studio_stats(UUID, DATE) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.studio_paid_between(UUID, DATE, DATE) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.refresh_studio_daily_stats() FROM PUBLIC, anon, authenticated;
GRANT  EXECUTE ON FUNCTION public.refresh_studio_daily_stats() TO service_role;
REVOKE EXECUTE ON FUNCTION public.get_studio_week_glance() FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.get_studio_week_glance() TO authenticated;

-- ── The daily read: 04:00 UTC ────────────────────────────────────────────────
SELECT cron.unschedule(jobid) FROM cron.job WHERE jobname = 'studio-daily-stats';
SELECT cron.schedule('studio-daily-stats', '0 4 * * *', $$SELECT public.refresh_studio_daily_stats()$$);
