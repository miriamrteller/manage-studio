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
export declare const MOST_PAID_LINE_KEY = "most_paid_line";
export declare const APPOINTMENT_REMINDER_KEY = "appointment_reminder";
export declare const QUOTE_NUDGE_KEY = "quote_nudge";
/** Fewer people than this in a class: "most have paid" says too much about too few, so it is left out. */
export declare const MOST_PAID_MIN_PEOPLE = 5;
/** True when the line may be shown: enough people hold a place and more than half have paid. */
export declare function mostHavePaid(input: {
    paid: number;
    total: number;
}): boolean;
/** The nudge goes this many days after the quote was sent. */
export declare const QUOTE_NUDGE_AFTER_DAYS = 7;
/** A missed run still sends it up to this many days later; after that it is too late to nudge. */
export declare const QUOTE_NUDGE_WINDOW_DAYS = 7;
/** The appointment reminder goes the day before (Israel date). */
export declare const APPOINTMENT_REMINDER_DAYS_BEFORE = 1;
//# sourceMappingURL=automaticNudges.d.ts.map