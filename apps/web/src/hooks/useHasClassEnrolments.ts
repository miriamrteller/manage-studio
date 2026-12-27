import { useQuery } from '@tanstack/react-query';
import { ENROLMENT_BLOCKING_DUPLICATE_STATUSES, RUNNING_CLASS_STATUSES } from '@shared/enrolmentStatuses';
import { supabase } from '@/lib/supabase';
import { useTenant } from '@/hooks/useTenant';
import { queryKeys } from '@/lib/queryKeys';

/**
 * Whether the studio has any open enrolment in a class that still runs. Asked only when Classes is
 * unticked: such a studio keeps its class settings on Automatic emails while those enrolments last
 * (owner, 24 Dec 2026). An enrolment left open on a cancelled class does not count (HQ bug,
 * 27 Dec 2026: a cancelled ₪1 test class kept "Class reminders" on a studio without classes).
 */
export function useHasClassEnrolments(enabled: boolean): boolean {
  const tenant = useTenant();
  const query = useQuery({
    queryKey: queryKeys.hasClassEnrolments(tenant?.id),
    enabled: enabled && Boolean(tenant?.id),
    queryFn: async (): Promise<boolean> => {
      const { count, error } = await supabase
        .from('engagements')
        .select('id, offerings!inner(offering_type, status)', { count: 'exact', head: true })
        .eq('tenant_id', tenant!.id)
        .eq('offerings.offering_type', 'class')
        .in('offerings.status', [...RUNNING_CLASS_STATUSES])
        .in('status', [...ENROLMENT_BLOCKING_DUPLICATE_STATUSES]);
      if (error) throw error;
      return (count ?? 0) > 0;
    },
  });
  return query.data === true;
}
