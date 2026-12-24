import { useQuery } from '@tanstack/react-query';
import { ENROLMENT_BLOCKING_DUPLICATE_STATUSES } from '@shared/enrolmentStatuses';
import { supabase } from '@/lib/supabase';
import { useTenant } from '@/hooks/useTenant';
import { queryKeys } from '@/lib/queryKeys';

/**
 * Whether the studio has any open class enrolment. Asked only when Classes is unticked: such a
 * studio keeps its class settings on Automatic emails while those enrolments last (owner, 24 Dec 2026).
 */
export function useHasClassEnrolments(enabled: boolean): boolean {
  const tenant = useTenant();
  const query = useQuery({
    queryKey: queryKeys.hasClassEnrolments(tenant?.id),
    enabled: enabled && Boolean(tenant?.id),
    queryFn: async (): Promise<boolean> => {
      const { count, error } = await supabase
        .from('engagements')
        .select('id, offerings!inner(offering_type)', { count: 'exact', head: true })
        .eq('tenant_id', tenant!.id)
        .eq('offerings.offering_type', 'class')
        .in('status', [...ENROLMENT_BLOCKING_DUPLICATE_STATUSES]);
      if (error) throw error;
      return (count ?? 0) > 0;
    },
  });
  return query.data === true;
}
