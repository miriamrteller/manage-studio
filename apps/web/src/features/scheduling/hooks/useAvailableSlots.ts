import { useQuery } from '@tanstack/react-query';
import { BookingService, type AvailableSlot } from '../bookingService';
import { ChangeBookingService } from '../changeBookingService';

import { queryKeys } from '@/lib/queryKeys';
/** The booking being moved, and its own secure link when the client isn't signed in. */
export interface MovingBooking {
  engagementId: string;
  token?: string | null;
}

/** The Book page's free times, or the times one booking can move to. */
export function slotsFor(
  subdomain: string,
  offeringId: string,
  range: { startDate: string; endDate: string },
  moving?: MovingBooking | null,
): Promise<AvailableSlot[]> {
  return moving
    ? ChangeBookingService.times(moving.engagementId, range, moving.token)
    : BookingService.getAvailableSlots(subdomain, offeringId, range);
}

/**
 * Loads bookable slots for the FullCalendar visible window (or a single day).
 * Refetches when the offering or date range changes. `moving`: the times that booking can move to,
 * worked out as if it weren't there (its own secure link, for a client who isn't signed in).
 */
export function useAvailableSlots(
  subdomain: string,
  offeringId: string | null,
  range: { startDate: string; endDate: string } | null,
  moving?: MovingBooking | null,
) {
  return useQuery<AvailableSlot[]>({
    queryKey: queryKeys.availableSlots(subdomain,
      offeringId,
      range?.startDate,
      range?.endDate,
      moving?.engagementId ?? null),
    queryFn: () =>
      slotsFor(subdomain, offeringId!, { startDate: range!.startDate, endDate: range!.endDate }, moving),
    enabled: !!subdomain && !!offeringId && !!range,
    staleTime: 30 * 1000,
  });
}
