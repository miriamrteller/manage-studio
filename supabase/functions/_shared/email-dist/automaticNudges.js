/* @ts-self-types="./automaticNudges.d.ts" */
/**
 * Three automatic emails the blog articles promise (owner, 23 Dec 2026, "Yes, all as written"):
 *
 * 1. "Most families have already paid" in the 1st and 2nd reminder for an unpaid class place.
 *    Shown only when it is true for that class: at least MOST_PAID_MIN_PEOPLE people hold a
 *    place and more than half of them have paid.
 * 2. A reminder the day before an appointment booked online.
 * 3. One gentle nudge on a quote nobody has answered, QUOTE_NUDGE_AFTER_DAYS after it was sent,
 *    while it is still valid. Never a second one.
 *
 * Each can be switched off in Notifications › Automatic emails (tenant_automatic_emails) and has
 * editable words (emailTexts.ts). Pure: used by the web app and, through email-dist, by the
 * Edge Functions; the SQL that finds what is due takes these numbers as arguments.
 */
/** The switch for each, in tenant_automatic_emails (missing row = on). */
export const MOST_PAID_LINE_KEY = 'most_paid_line';
export const APPOINTMENT_REMINDER_KEY = 'appointment_reminder';
export const QUOTE_NUDGE_KEY = 'quote_nudge';
/** Fewer people than this in a class: "most have paid" says too much about too few, so it is left out. */
export const MOST_PAID_MIN_PEOPLE = 5;
/** True when the line may be shown: enough people hold a place and more than half have paid. */
export function mostHavePaid(input) {
    const paid = Math.max(0, Math.floor(input.paid));
    const total = Math.max(0, Math.floor(input.total));
    return total >= MOST_PAID_MIN_PEOPLE && paid <= total && paid * 2 > total;
}
/** The nudge goes this many days after the quote was sent. */
export const QUOTE_NUDGE_AFTER_DAYS = 7;
/** A missed run still sends it up to this many days later; after that it is too late to nudge. */
export const QUOTE_NUDGE_WINDOW_DAYS = 7;
/** The appointment reminder goes the day before (Israel date). */
export const APPOINTMENT_REMINDER_DAYS_BEFORE = 1;
