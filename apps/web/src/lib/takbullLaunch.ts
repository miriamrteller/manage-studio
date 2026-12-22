import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';

import { queryKeys } from '@/lib/queryKeys';
/**
 * Takbull PR 8 (docs/plans/TAKBULL-INTEGRATION.md): whether new studios are offered Takbull,
 * pre-selected, in the setup wizard (platform_billing_settings.takbull_launched, read through
 * is_takbull_launched). Off until the owner launches it through a reviewed prod-task. If the
 * switch can't be read, the answer is "not launched": the wizard then shows today's choices.
 *
 * Never changes an existing studio (owner rule, 7 Dec 2026: a live studio makes its own switch).
 */
export function useTakbullLaunched(): boolean {
  const query = useQuery({
    queryKey: queryKeys.takbullLaunched(),
    staleTime: 5 * 60_000,
    retry: false,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('is_takbull_launched');
      if (error) return false;
      return data === true;
    },
  });
  return query.data === true;
}
