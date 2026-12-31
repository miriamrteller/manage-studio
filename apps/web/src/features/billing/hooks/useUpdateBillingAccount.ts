import { useQueryClient } from '@tanstack/react-query';
import { useMutation } from '@/lib/useMutation';
import { BillingAccountService } from '../service';
import { useTenant } from '@/hooks/useTenant';
import type { BillingAccountUpdate } from '@shared/schemas';

import { queryKeys } from '@/lib/queryKeys';
/** Save business invoice details / status of a billing account; refreshes list and detail. */
export function useUpdateBillingAccount(id: string, options?: { onSuccess?: () => void }) {
  const tenant = useTenant();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (changes: BillingAccountUpdate) => {
      if (!tenant) throw new Error('Tenant not initialized');
      return BillingAccountService.update(tenant, id, changes);
    },
    onSuccess: async () => {
      if (tenant?.id) {
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: queryKeys.billingAccounts(tenant.id) }),
          queryClient.invalidateQueries({ queryKey: queryKeys.billingAccount(tenant.id, id) }),
          // The number on the client's receipts follows the one here.
          queryClient.invalidateQueries({ queryKey: queryKeys.clientReceiptDetails(tenant.id) }),
        ]);
      }
      options?.onSuccess?.();
    },
  });
}
