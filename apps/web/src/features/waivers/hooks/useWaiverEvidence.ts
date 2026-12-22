import { useQuery } from '@tanstack/react-query';
import { WaiverService, type WaiverEvidenceFilters } from '../service';
import { useTenant } from '@/hooks/useTenant';

import { queryKeys } from '@/lib/queryKeys';
const PAGE_SIZE = 50;

export function useWaiverEvidence(page = 1, filters: WaiverEvidenceFilters = {}) {
  const tenant = useTenant();

  return useQuery({
    queryKey: queryKeys.waiverEvidence(tenant?.id, page, filters),
    queryFn: async () => {
      if (!tenant) throw new Error('Tenant not initialized');
      return WaiverService.listEvidence(tenant, { page, pageSize: PAGE_SIZE, ...filters });
    },
    enabled: !!tenant?.id,
  });
}
