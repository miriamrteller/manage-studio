import { useQuery } from '@tanstack/react-query';
import type { Engagement } from '@shared/schemas';
import { useTenant } from '@/hooks/useTenant';
import { EnrolmentService } from '../service';
import { buildEnrolledOfferingKeys, buildPendingPaymentByKey } from '../lib/enrolled-offerings';

import { queryKeys } from '@/lib/queryKeys';
/** One fetch of the person's enrolments, shared by both hooks below (same query key). */
function usePersonEnrolmentsQuery<T>(
  personId: string | undefined,
  enabled: boolean,
  select: (enrolments: Engagement[]) => T,
) {
  const tenant = useTenant();

  return useQuery({
    queryKey: queryKeys.personExistingEnrolments(tenant?.id, personId),
    queryFn: async (): Promise<Engagement[]> => {
      if (!tenant || !personId) return [];

      const { enrolments } = await EnrolmentService.list(tenant, {
        personId,
        pageSize: 200,
      });

      return enrolments;
    },
    select,
    enabled: enabled && Boolean(tenant?.id && personId),
    staleTime: 60 * 1000,
  });
}

export function usePersonExistingEnrolments(
  personId?: string,
  enabled: boolean = true,
) {
  return usePersonEnrolmentsQuery(personId, enabled, buildEnrolledOfferingKeys);
}

/** The person's enrolments waiting for payment, by class + term key. */
export function usePersonPendingPayments(personId?: string, enabled: boolean = true) {
  return usePersonEnrolmentsQuery(personId, enabled, buildPendingPaymentByKey);
}
