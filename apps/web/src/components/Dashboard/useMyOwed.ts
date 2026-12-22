import { useQuery } from '@tanstack/react-query';
import type { OwedItem } from '@shared/owed';
import { supabase } from '@/lib/supabase';
import { useTenant } from '@/hooks/useTenant';
import { queryKeys } from '@/lib/queryKeys';

/**
 * What the signed-in parent or client still owes, for themselves and their family (audit C15).
 * The `owed` Edge Function answers a client with only their own family's lines, worked out by
 * the same rules as the studio's Owed to you, so both always show the same amount.
 */
export function useMyOwed(enabled = true) {
  const tenant = useTenant();
  return useQuery({
    queryKey: queryKeys.myOwed(tenant?.id),
    enabled: enabled && !!tenant?.id,
    queryFn: async (): Promise<OwedItem[]> => {
      const { data, error } = await supabase.functions.invoke<{ items: OwedItem[] }>('owed', { body: {} });
      if (error) throw error;
      return data?.items ?? [];
    },
  });
}
