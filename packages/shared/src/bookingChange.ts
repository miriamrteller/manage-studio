/**
 * Moving or cancelling a booked appointment (owner, 21 Dec 2026: "Yes, all phases as drawn").
 *
 * - The studio can move a booking to any free time, whenever it likes.
 * - A client can move or cancel their own booking online up to the studio's late-cancel time
 *   (tenant_scheduling_settings.late_cancel_hours, default 24). Closer to the time they are
 *   told to contact the studio instead. That is a notice, never a block on anything else.
 * - A move never touches payments. A client's cancel gives the money back by itself only when the
 *   studio ticked "Give the money back when they cancel in time" (refund_on_client_cancel, owner,
 *   29 Dec 2026); otherwise the studio refunds from the payment if it wants.
 *
 * Pure and dependency-free: used by the web app and, through email-dist, by the Edge Functions.
 */

/** Bookings in these states hold a time and can be moved or cancelled. */
export const BOOKING_CHANGEABLE_STATUSES = ['active', 'pending_payment', 'pending_waiver'] as const;
export type BookingChangeableStatus = (typeof BOOKING_CHANGEABLE_STATUSES)[number];

/** The late-cancel time when the studio has not set one. */
export const DEFAULT_LATE_CANCEL_HOURS = 24;

/** True when `now` is within `lateCancelHours` before `startsAt` (or after it started). */
export function isLateCancellation(startsAt: string, lateCancelHours: number, nowMs: number = Date.now()): boolean {
  const startMs = new Date(startsAt).getTime();
  if (Number.isNaN(startMs)) return false;
  const windowMs = Math.max(0, lateCancelHours) * 60 * 60 * 1000;
  return nowMs >= startMs - windowMs;
}

export type ClientChangeCheck = 'ok' | 'too_late' | 'not_changeable';

/** Whether a client may move or cancel this booking online themselves. */
export function clientCanChangeBooking(input: {
  status: string;
  startsAt: string | null;
  lateCancelHours: number | null | undefined;
  nowMs?: number;
}): ClientChangeCheck {
  if (!input.startsAt) return 'not_changeable';
  if (!(BOOKING_CHANGEABLE_STATUSES as readonly string[]).includes(input.status)) return 'not_changeable';
  const hours = input.lateCancelHours ?? DEFAULT_LATE_CANCEL_HOURS;
  return isLateCancellation(input.startsAt, hours, input.nowMs ?? Date.now()) ? 'too_late' : 'ok';
}

/** The last moment a client can move or cancel online, or null when it can't be worked out. */
export function clientChangeUntil(startsAt: string, lateCancelHours: number | null | undefined): string | null {
  const startMs = new Date(startsAt).getTime();
  if (Number.isNaN(startMs)) return null;
  return new Date(startMs - Math.max(0, lateCancelHours ?? DEFAULT_LATE_CANCEL_HOURS) * 60 * 60 * 1000).toISOString();
}

/** Why a booking was cancelled when the client didn't pay in time and the package lets the time go. */
export const UNPAID_RELEASED = 'unpaid_released';

/** The new end time for a move: the booking keeps its length. */
export function movedEndsAt(oldStartsAt: string, oldEndsAt: string, newStartsAt: string): string | null {
  const start = new Date(oldStartsAt).getTime();
  const end = new Date(oldEndsAt).getTime();
  const next = new Date(newStartsAt).getTime();
  if ([start, end, next].some(Number.isNaN) || end <= start) return null;
  return new Date(next + (end - start)).toISOString();
}

/** True when two time ranges share any minute. */
export function rangesOverlap(aStart: string, aEnd: string, bStart: string, bEnd: string): boolean {
  return new Date(aStart).getTime() < new Date(bEnd).getTime() && new Date(aEnd).getTime() > new Date(bStart).getTime();
}
