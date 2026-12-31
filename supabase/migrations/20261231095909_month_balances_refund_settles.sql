-- A part refund made a class month look unpaid (bug, 31 Dec 2026). enrolment_month_balances read
-- only 'succeeded' payments, so a month payment with part of it given back ('partially_refunded')
-- or all of it ('refunded') dropped out of the month's balance. The server (periodPaid) had the
-- same short list.
--
-- Now both count every payment where money moved (the list in ACCOUNTANT_EXPORT_STATUSES,
-- packages/shared/src/vatPeriodSummary.ts), and a refund settles its part (coordinator for the
-- owner, 31 Dec 2026): what was paid still covers the month, so it is never owed or chased again.
-- Only 'succeeded' rows counted before, and those never carry a refund, so no existing balance
-- changes. No payment rows change.
SET lock_timeout = '10s';

CREATE OR REPLACE VIEW public.enrolment_month_balances
WITH (security_invoker = on) AS
SELECT
  p.tenant_id,
  p.engagement_id,
  p.paid_for_period AS period,
  max(p.period_due_minor)::INT AS due_minor,
  sum(p.total_amount_minor)::INT AS paid_minor,
  GREATEST(0, max(p.period_due_minor) - sum(p.total_amount_minor))::INT AS left_minor,
  min(p.paid_at) AS first_paid_at,
  max(p.paid_at) AS last_paid_at
FROM public.payments p
WHERE p.status IN ('succeeded', 'partially_refunded', 'refunded', 'disputed')
  AND p.engagement_id IS NOT NULL
  AND p.paid_for_period IS NOT NULL
  AND p.period_due_minor IS NOT NULL
  AND p.charge_type IN ('initial', 'renewal')
GROUP BY p.tenant_id, p.engagement_id, p.paid_for_period;

REVOKE ALL ON public.enrolment_month_balances FROM anon;
GRANT SELECT ON public.enrolment_month_balances TO authenticated, service_role;
