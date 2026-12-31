import { useQuery } from '@tanstack/react-query';
import { useTenant } from '@/hooks/useTenant';
import { queryKeys } from '@/lib/queryKeys';
import { previewRecipients } from '../services/notificationBlastService';

/**
 * How many people a whole-studio choice reaches, shown beside it in Compose (owner yes, 31 Dec
 * 2026). Undefined while loading or when the count can't be read: the choice then shows no number.
 */
export function useBlastAudienceCount(scope: 'all' | 'everyone', enabled: boolean): number | undefined {
  const tenant = useTenant();
  const query = useQuery({
    queryKey: queryKeys.notificationBlastCount(tenant?.id, scope),
    queryFn: async () => (await previewRecipients({ scope })).length,
    enabled: enabled && !!tenant,
    staleTime: 60_000,
  });
  return query.data;
}
