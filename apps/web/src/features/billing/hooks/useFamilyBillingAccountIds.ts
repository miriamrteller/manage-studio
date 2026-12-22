import { useQuery } from '@tanstack/react-query';
import { BillingAccountService } from '../service';
import { useTenant } from '@/hooks/useTenant';
import { queryKeys } from '@/lib/queryKeys';

/** The billing accounts of one family: shown on the family's page (audit C2, one Families list). */
export function useFamilyBillingAccountIds(familyId: string | null | undefined, enabled = true) {
  const tenant = useTenant();
  return useQuery({
    queryKey: queryKeys.billingAccount(tenant?.id, 'family', familyId),
    queryFn: async () => {
      if (!tenant || !familyId) return [];
      return BillingAccountService.idsForFamily(tenant, familyId);
    },
    enabled: enabled && !!tenant?.id && !!familyId,
  });
}
