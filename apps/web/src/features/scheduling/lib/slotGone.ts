import type { QueryClient } from '@tanstack/react-query';
import { queryKeys } from '@/lib/queryKeys';

/**
 * create_scheduling_hold refused the time: it is no longer one the booking page offers (taken,
 * inside the notice, past the daily limit, next to a booking). One test, used by every screen that
 * takes a time, so each can show the times again.
 */
export function isSlotGone(error: unknown): boolean {
  return /slot no longer available/i.test(String((error as { message?: unknown } | null)?.message ?? ''));
}

/** Read the offered times again, after a refusal. */
export function refreshOfferedTimes(queryClient: QueryClient): void {
  void queryClient.invalidateQueries({ queryKey: queryKeys.availableSlots() });
  void queryClient.invalidateQueries({ queryKey: queryKeys.nextAvailableSlot() });
}
