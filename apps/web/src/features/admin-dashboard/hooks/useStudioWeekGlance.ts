import { useQuery } from '@tanstack/react-query';
import { useTenant } from '@/hooks/useTenant';
import { getStudioWeekGlance } from '../services/studioWeekService';

import { queryKeys } from '@/lib/queryKeys';
export function useStudioWeekGlance({ enabled = true }: { enabled?: boolean } = {}) {
  const tenant = useTenant();
  return useQuery({
    queryKey: queryKeys.studioWeekGlance(tenant?.id),
    queryFn: getStudioWeekGlance,
    enabled: enabled && Boolean(tenant?.id),
    // The figures change once a day; no need to ask again on every visit.
    staleTime: 15 * 60 * 1000,
    retry: 1,
  });
}
