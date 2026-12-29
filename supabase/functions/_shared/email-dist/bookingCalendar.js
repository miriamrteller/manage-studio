/* @ts-self-types="./bookingCalendar.d.ts" */
import { copy } from './i18n/copy.js';
/** Booking statuses that take the time. The SQL rules list the same ones (guarded by a test). */
export const BOOKING_HOLDS_TIME_STATUSES = ['pending_payment', 'active', 'pending_waiver'];
/** True when a booking in this status has taken its time (and so belongs in Google Calendar). */
export function bookingHoldsTime(status) {
    return BOOKING_HOLDS_TIME_STATUSES.includes(status ?? '');
}
/** True when nothing has been paid for the booking yet (it is still waiting for its payment). */
export function bookingNotPaidYet(status) {
    return status === 'pending_payment';
}
/** The Google Calendar title: "Facial — Dana Levi", with "(not paid yet)" while unpaid. */
export function bookingCalendarTitle(language, input, studioWords) {
    const what = input.offeringName?.trim() || copy(language, 'booking_calendar.appointment', {}, studioWords);
    const who = input.personName?.trim();
    const title = who ? `${what} — ${who}` : what;
    return bookingNotPaidYet(input.status) ? copy(language, 'booking_calendar.not_paid_yet', { title }) : title;
}
