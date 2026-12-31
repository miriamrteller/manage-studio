import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useMutation } from '@/lib/useMutation';
import { supabase } from '@/lib/supabase';
import { useTenant } from '@/hooks/useTenant';
import { queryKeys } from '@/lib/queryKeys';
import type { OwnWordsChoice } from '@shared/payText';

/**
 * The studio's pick between its own "how to pay" words and its ways to pay
 * (tenants.offline_instructions_choice; rule in @shared/payText). Its words are never
 * deleted, so "Bring my words back" only clears the pick.
 */
export function usePayTextChoice() {
  const tenant = useTenant();
  const queryClient = useQueryClient();
  const key = ['pay-text-choice', tenant?.id] as const;
  const query = useQuery({
    queryKey: key,
    enabled: Boolean(tenant?.id),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('tenants')
        .select('offline_payment_instructions, offline_instructions_choice')
        .eq('id', tenant!.id)
        .maybeSingle();
      if (error) throw error;
      return {
        ownWords: (data?.offline_payment_instructions as string | null) ?? null,
        choice: (data?.offline_instructions_choice as OwnWordsChoice | null) ?? null,
      };
    },
  });
  const save = useMutation({
    mutationFn: async (choice: OwnWordsChoice | null) => {
      if (!tenant?.id) throw new Error('Tenant not loaded');
      const { error } = await supabase.from('tenants').update({ offline_instructions_choice: choice }).eq('id', tenant.id);
      if (error) throw error;
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: key });
      await queryClient.invalidateQueries({ queryKey: queryKeys.tenant() });
    },
  });
  return { query, save };
}
