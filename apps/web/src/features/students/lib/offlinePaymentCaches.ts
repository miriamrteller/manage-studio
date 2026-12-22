import type { QueryClient } from '@tanstack/react-query';
import { OWED_QUERY_KEY } from '@/features/finance-admin/hooks/useOwed';
import { MONTHLY_PLAN_QUERY } from '@/features/finance/lib/monthlyPlanQuery';

import { queryKeys } from '@/lib/queryKeys';
/**
 * Everything that shows a payment or an enrolment's paid state, so recording a
 * payment at the studio updates the Students list and Finance at once, not
 * after the 5-minute cache. What is still owed (Owes box, Owed to you, Home), the monthly plan
 * and the list of things to pay for refresh too, so a part payment shows what is left at once.
 */
export function offlinePaymentQueryKeys(tenantId: string | undefined, personId: string): ReadonlyArray<readonly unknown[]> {
  return [
    queryKeys.studentDetailPayments(tenantId, personId),
    queryKeys.studentDetailEnrolments(tenantId, personId),
    queryKeys.students(tenantId),
    queryKeys.studentsListEnrolments(tenantId),
    queryKeys.financeSummary(tenantId),
    queryKeys.outstandingEngagements(tenantId),
    queryKeys.paymentsLog(tenantId),
    queryKeys.clientPaymentProofs(),
    queryKeys.personExistingEnrolments(tenantId, personId),
    [OWED_QUERY_KEY],
    [MONTHLY_PLAN_QUERY],
    queryKeys.recordPaymentOpenItems(tenantId, personId),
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
