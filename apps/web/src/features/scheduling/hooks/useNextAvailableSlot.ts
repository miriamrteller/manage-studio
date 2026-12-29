import { useQuery } from '@tanstack/react-query';
import { BookingService, type AvailableSlot } from '../bookingService';
import { addStudioDays, studioDate } from '@shared/studioTime';

import { queryKeys } from '@/lib/queryKeys';
/** Matches get-available-slots max inclusive range; covers default booking_window_days. */
export const NEXT_SLOT_SEARCH_DAYS = 61;

/**
 * Earliest bookable slot for an offering from today forward (within the edge
 * function’s range cap). Used to open the booking calendar on a useful day and
 * power the “Next available” toolbar button.
 */
export function useNextAvailableSlot(subdomain: string, offeringId: string | null, enabled = true) {
  return useQuery<AvailableSlot | null>({
    queryKey: queryKeys.nextAvailableSlot(subdomain, offeringId),
    queryFn: async () => {
      const startDate = studioDate(new Date());
      const endDate = addStudioDays(startDate, NEXT_SLOT_SEARCH_DAYS);
      const slots = await BookingService.getAvailableSlots(subdomain, offeringId!, {
        startDate,
        endDate,
      });
      return slots[0] ?? null;
    },
    enabled: enabled && !!subdomain && !!offeringId,
    staleTime: 30 * 1000,
  });
}
