import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useMutation } from '@/lib/useMutation';
import { useTenant } from '@/hooks/useTenant';
import { payDirectFromSettings, type PayDirectWay } from '@shared/paymentMethods';
import { PayDirectService, type StudioPayWays } from './payDirectService';

/** The studio's ways to be paid directly (Settings › Online payments), for every checkout. */
export function useStudioPayWays() {
  const tenant = useTenant();
  const queryClient = useQueryClient();
  const key = ['studio-pay-ways', tenant?.id] as const;
  const ways = useQuery({
    queryKey: key,
    queryFn: () => PayDirectService.getStudioWays(tenant!.id),
    enabled: Boolean(tenant?.id),
  });
  const save = useMutation({
    mutationFn: (values: StudioPayWays) => PayDirectService.saveStudioWays(tenant!.id, values),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: key }),
  });
  return { ways, save };
}

/** The studio's ways as clients see them (for the name of an own way, such as "Zelle"). */
export function useStudioPayDirectWays(): PayDirectWay[] {
  return payDirectFromSettings(useStudioPayWays().ways.data)?.ways ?? [];
}
