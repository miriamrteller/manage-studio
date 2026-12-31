import { useQueryClient } from '@tanstack/react-query';
import { useMutation } from '@/lib/useMutation';
import { useTenant } from '@/hooks/useTenant';
import { EnrolmentCancellationService } from '../lib/cancelEnrolment';
import type { CancelEnrolmentInputSchema } from '@shared/schemas';
import type { z } from 'zod';

import { queryKeys } from '@/lib/queryKeys';
import { refreshClientLists } from '@/lib/clientLists';
interface UseCancelEnrolmentOptions {
  personId: string;
  onSuccess?: () => void;
  /** The enrolment is active (paid): cancel it and stop its monthly plan. */
  active?: boolean;
}

export function useCancelEnrolment({ personId, onSuccess, active = false }: UseCancelEnrolmentOptions) {
  const tenant = useTenant();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (input: z.infer<typeof CancelEnrolmentInputSchema>) => {
      if (!tenant) throw new Error('Tenant not initialized');
      return active
        ? EnrolmentCancellationService.cancelActive(tenant, input)
        : EnrolmentCancellationService.cancelPrePayment(tenant, input);
    },
    onSuccess: async () => {
      if (!tenant?.id) return;
      const tenantId = tenant.id;
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.studentDetailEnrolments(tenantId, personId) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.studentsListEnrolments(tenantId) }),
        refreshClientLists(queryClient),
        queryClient.invalidateQueries({ queryKey: queryKeys.allEnrolledPersonIds(tenantId) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.enrolledPersonIds(tenantId) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.enrolments(tenantId) }),
      ]);
      onSuccess?.();
    },
  });
}
