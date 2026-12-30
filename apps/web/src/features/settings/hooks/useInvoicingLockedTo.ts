import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { useTenant } from '@/hooks/useTenant';
import { queryKeys } from '@/lib/queryKeys';

/**
 * The receipts software this studio is connected to, which it can't change to another (owner, 30 Dec
 * 2026). null = it can still choose. The database refuses the change too (guard_invoicing_software).
 */
export function useInvoicingLockedTo(): string | null {
  const tenant = useTenant();
  const { data } = useQuery({
    // The choice is part of the key, so the answer follows a change of it at once.
    queryKey: queryKeys.invoicingLockedTo(tenant?.id, tenant?.invoicing_provider),
    enabled: !!tenant?.id,
    queryFn: async () => {
      const { data: lockedTo, error } = await supabase.rpc('my_invoicing_locked_to');
      if (error) throw error;
      return lockedTo ?? null;
    },
  });
  return data ?? null;
}
