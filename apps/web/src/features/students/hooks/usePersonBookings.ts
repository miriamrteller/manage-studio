import { useQuery } from '@tanstack/react-query';
import { useTenant } from '@/hooks/useTenant';
import { AppointmentsService } from '@/features/scheduling/appointmentsService';
import { queryKeys } from '@/lib/queryKeys';

/**
 * A person's bookings (appointments). `excludeIds`: engagements shown elsewhere on the page (their
 * projects), so nothing shows twice. Off for studios without appointments.
 */
export function usePersonBookings(personId: string, { enabled, excludeIds }: { enabled: boolean; excludeIds: ReadonlySet<string> }) {
  const tenant = useTenant();
  const { data = [], isLoading, isError } = useQuery({
    queryKey: queryKeys.personBookings(tenant?.id, personId),
    queryFn: () => AppointmentsService.list(tenant as never, personId),
    enabled: enabled && !!tenant?.id,
  });
  return { bookings: data.filter((row) => !excludeIds.has(row.id)), isLoading, isError };
}
