/**
 * When a booking takes its time, and how it shows in the studio's Google Calendar (owner, 24 Dec
 * 2026: "Yes, all three as drawn"). One rule, used by the booking page's free times (SQL
 * get_available_slots), the reminder the day before (list_due_appointment_reminders), the Diary
 * and Google Calendar, so they never disagree again: a booking waiting for payment has taken its
 * time, so it is in the calendar too, marked "not paid yet" until it is paid.
 */
import type { Language } from './i18n/languages.js';
import type { StudioWords } from './config/studio-words.js';
/** Booking statuses that take the time. The SQL rules list the same ones (guarded by a test). */
export declare const BOOKING_HOLDS_TIME_STATUSES: readonly ["pending_payment", "active", "pending_waiver"];
/** True when a booking in this status has taken its time (and so belongs in Google Calendar). */
export declare function bookingHoldsTime(status: string | null | undefined): boolean;
/** True when nothing has been paid for the booking yet (it is still waiting for its payment). */
export declare function bookingNotPaidYet(status: string | null | undefined): boolean;
/** The Google Calendar title: "Facial — Dana Levi", with "(not paid yet)" while unpaid. */
export declare function bookingCalendarTitle(language: Language, input: {
    offeringName: string | null | undefined;
    personName: string | null | undefined;
    status: string | null | undefined;
}, studioWords?: StudioWords): string;
//# sourceMappingURL=bookingCalendar.d.ts.map