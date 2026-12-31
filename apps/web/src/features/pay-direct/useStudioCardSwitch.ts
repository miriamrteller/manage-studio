import { useQueryClient } from '@tanstack/react-query';
import { useMutation } from '@/lib/useMutation';
import { supabase } from '@/lib/supabase';
import { useTenant } from '@/hooks/useTenant';
import { queryKeys } from '@/lib/queryKeys';

/**
 * The studio's "Card (online)" switch (tenants.takes_cards; Settings > Online payments).
 * One switch for the whole studio; what it means is decided by cardPaymentOffered only.
 */
export function useStudioCardSwitch() {
  const tenant = useTenant();
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: async (on: boolean) => {
      if (!tenant?.id) throw new Error('Tenant not loaded');
      const { error } = await supabase.from('tenants').update({ takes_cards: on }).eq('id', tenant.id);
      if (error) throw error;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.tenant() }),
  });
  return { on: tenant?.takes_cards !== false, save: (on: boolean) => mutation.mutateAsync(on) };
}
