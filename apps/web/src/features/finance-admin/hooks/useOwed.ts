import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { groupOwedByClient, type OwedClient, type OwedItem } from '@shared/owed';
import { supabase } from '@/lib/supabase';
import { useTenant } from '@/hooks/useTenant';

export const OWED_QUERY_KEY = 'owed-to-studio';

async function loadOwed(personId: string | null): Promise<OwedItem[]> {
  const { data, error } = await supabase.functions.invoke<{ items: OwedItem[] }>('owed', {
    body: { person_id: personId },
  });
  if (error) throw error;
  return data?.items ?? [];
}

/**
 * What clients owe: the whole studio, or one client (personId). The same numbers everywhere:
 * Finance > Owed to you, the Owes box and column on People, and Home's money line.
 */
export function useOwed(options: { personId?: string | null; enabled?: boolean } = {}) {
  const tenant = useTenant();
  const personId = options.personId ?? null;
  const query = useQuery({
    queryKey: [OWED_QUERY_KEY, tenant?.id, personId],
    enabled: (options.enabled ?? true) && !!tenant?.id,
    queryFn: () => loadOwed(personId),
  });
  const clients: OwedClient[] = useMemo(() => groupOwedByClient(query.data ?? []), [query.data]);
  return { items: query.data ?? [], clients, isLoading: query.isLoading, error: query.error };
}
