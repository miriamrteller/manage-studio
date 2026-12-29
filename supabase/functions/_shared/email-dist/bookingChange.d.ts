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
export declare const BOOKING_CHANGEABLE_STATUSES: readonly ["active", "pending_payment", "pending_waiver"];
export type BookingChangeableStatus = (typeof BOOKING_CHANGEABLE_STATUSES)[number];
/** The late-cancel time when the studio has not set one. */
export declare const DEFAULT_LATE_CANCEL_HOURS = 24;
/** True when `now` is within `lateCancelHours` before `startsAt` (or after it started). */
export declare function isLateCancellation(startsAt: string, lateCancelHours: number, nowMs?: number): boolean;
export type ClientChangeCheck = 'ok' | 'too_late' | 'not_changeable';
/** Whether a client may move or cancel this booking online themselves. */
export declare function clientCanChangeBooking(input: {
    status: string;
    startsAt: string | null;
    lateCancelHours: number | null | undefined;
    nowMs?: number;
}): ClientChangeCheck;
/** The last moment a client can move or cancel online, or null when it can't be worked out. */
export declare function clientChangeUntil(startsAt: string, lateCancelHours: number | null | undefined): string | null;
/** Why a booking was cancelled when the client didn't pay in time and the package lets the time go. */
export declare const UNPAID_RELEASED = "unpaid_released";
/** The new end time for a move: the booking keeps its length. */
export declare function movedEndsAt(oldStartsAt: string, oldEndsAt: string, newStartsAt: string): string | null;
/** True when two time ranges share any minute. */
export declare function rangesOverlap(aStart: string, aEnd: string, bStart: string, bEnd: string): boolean;
//# sourceMappingURL=bookingChange.d.ts.map