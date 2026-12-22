import { useQuery } from '@tanstack/react-query';
import { BillingAccountService, type BillingSortField, DEFAULT_BILLING_SORT } from '../service';
import { useTenant } from '@/hooks/useTenant';
import type { SortOrder } from '@/lib/list-query';

import { queryKeys } from '@/lib/queryKeys';
const PAGE_SIZE = 20;

interface UseBillingAccountsOptions {
  page?: number;
  searchQuery?: string;
  statuses?: string[];
  sortField?: BillingSortField;
  sortOrder?: SortOrder;
  enabled?: boolean;
}

export function useBillingAccounts({
  page = 1,
  searchQuery = '',
  statuses = [],
  sortField = DEFAULT_BILLING_SORT.field,
  sortOrder = DEFAULT_BILLING_SORT.order,
  enabled = true,
}: UseBillingAccountsOptions = {}) {
  const tenant = useTenant();

  return useQuery({
    queryKey: queryKeys.billingAccounts(tenant?.id,
      page,
      searchQuery,
      statuses,
      sortField,
      sortOrder),
    queryFn: async () => {
      if (!tenant) throw new Error('Tenant not initialized');
      return BillingAccountService.list(tenant, {
        page,
        pageSize: PAGE_SIZE,
        searchQuery,
        statuses,
        sortField,
        sortOrder,
      });
    },
    enabled: enabled && !!tenant?.id,
    staleTime: 5 * 60 * 1000,
    gcTime: 10 * 60 * 1000,
    retry: 1,
  });
}
