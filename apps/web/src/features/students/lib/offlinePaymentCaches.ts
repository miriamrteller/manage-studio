import type { QueryClient } from '@tanstack/react-query';
import { OWED_QUERY_KEY } from '@/features/finance-admin/hooks/useOwed';
import { MONTHLY_PLAN_QUERY } from '@/features/finance/lib/monthlyPlanQuery';

/**
 * Everything that shows a payment or an enrolment's paid state, so recording a
 * payment at the studio updates the Students list and Finance at once, not
 * after the 5-minute cache. What is still owed (Owes box, Owed to you, Home), the monthly plan
 * and the list of things to pay for refresh too, so a part payment shows what is left at once.
 */
export function offlinePaymentQueryKeys(tenantId: string | undefined, personId: string): unknown[][] {
  return [
    ['student-detail-payments', tenantId, personId],
    ['student-detail-enrolments', tenantId, personId],
    ['students', tenantId],
    ['students-list-enrolments', tenantId],
    ['finance-summary', tenantId],
    ['outstanding-engagements', tenantId],
    ['payments-log', tenantId],
    ['client-payment-proofs'],
    ['person-existing-enrolments', tenantId, personId],
    [OWED_QUERY_KEY],
    [MONTHLY_PLAN_QUERY],
    ['record-payment-open-items', tenantId, personId],
  ];
}

export function invalidateAfterOfflinePayment(
  queryClient: QueryClient,
  tenantId: string | undefined,
  personId: string,
): void {
  for (const queryKey of offlinePaymentQueryKeys(tenantId, personId)) {
    void queryClient.invalidateQueries({ queryKey });
  }
}
