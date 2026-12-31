-- Refunds counted once in every income total (bug, 31 Dec 2026).
--
-- A full refund marks the payment 'refunded' and adds a minus row that 'succeeded'. The income
-- sum counted only 'succeeded' and 'partially_refunded', so it dropped the payment and kept the
-- minus: ₪500 refunded in full counted as -₪500, not ₪0, and the month it was paid in lost the
-- ₪500. The 12-month chart, the VAT card and the accountant export count every row where money
-- moved, so they were right and disagreed with the total beside them.
--
-- The cause was one rule written twice (finance_summary_for_tenant and studio_paid_between),
-- both with the short list. Now studio_paid_between is the only place the income sum is written,
-- with the same list as ACCOUNTANT_EXPORT_STATUSES in packages/shared/src/vatPeriodSummary.ts,
-- and the Finance total (and so the AI finance link and Ask OpalSwift) uses it.
-- No payment row, amount, date or receipt changes.

SET lock_timeout = '10s';

CREATE OR REPLACE FUNCTION public.studio_paid_between(p_tenant_id UUID, p_from DATE, p_to DATE)
RETURNS BIGINT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT (
    COALESCE((
      -- Every row where money moved. A refund is its own minus row on the day it was given,
      -- so the payment it gives back still counts, whatever its status now.
      SELECT SUM(total_amount_minor)
      FROM payments
      WHERE tenant_id = p_tenant_id
        AND status IN ('succeeded', 'partially_refunded', 'refunded', 'disputed')
        AND paid_at IS NOT NULL
        AND (paid_at AT TIME ZONE 'Asia/Jerusalem')::date BETWEEN p_from AND p_to
    ), 0) + COALESCE((
      SELECT SUM(amount_minor)
      FROM imported_income
      WHERE tenant_id = p_tenant_id
        -- Once a receipt is sent the row is a payment, counted above.
        AND payment_id IS NULL
        AND income_date BETWEEN p_from AND p_to
    ), 0)
  )::bigint
$$;
REVOKE EXECUTE ON FUNCTION public.studio_paid_between(UUID, DATE, DATE) FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- The money summary: its income is studio_paid_between, so the sum is written once.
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
    public.studio_paid_between(p_tenant_id, p_start_date, p_end_date),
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
