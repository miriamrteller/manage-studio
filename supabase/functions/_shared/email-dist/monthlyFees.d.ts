import type { Language } from './i18n/languages.js';
/** The switch in tenant_automatic_emails (missing row = on), the words key and the release id. */
export declare const MONTHLY_REMINDER_KEY = "monthly_reminder";
/**
 * The first month that counts. Before OpalSwift followed monthly fees, nothing asked a studio to
 * record every month, so a plan still standing on an older month says nothing about who paid:
 * it is left alone until the studio brings it up to date.
 */
export declare const MONTHLY_FEES_FROM = "2027-01";
/** The days of the month the reminders go, unless the studio picks others. */
export declare const MONTHLY_REMINDER_DAYS: MonthlyReminderDays;
/** The studio hears this many days before the first reminder. */
export declare const MONTHLY_NOTICE_DAYS_BEFORE = 2;
/** The first reminder can go from the 3rd (the studio hears on the 1st), the second up to the 28th. */
export declare const MONTHLY_FIRST_DAY_RANGE: readonly [3, 20];
export declare const MONTHLY_SECOND_DAY_MAX = 28;
/** At least this many days between the two. */
export declare const MONTHLY_DAYS_APART = 5;
export type MonthlyReminderDays = readonly [first: number, second: number];
/** True when the two days can be used. */
export declare function monthlyReminderDaysOk(first: number, second: number): boolean;
/** tenant_automatic_emails.month_days as saved; the usual days when there are none. */
export declare function monthlyReminderDays(raw: unknown): MonthlyReminderDays;
/** The second days that go with a first day, for the setting. */
export declare function secondDayChoices(first: number): number[];
export declare function firstDayChoices(): number[];
/** The month after a month: 2026-12 → 2027-01. */
export declare function nextMonthOf(period: string): string;
export interface MonthlyPlanDates {
    /** billing_schedules.next_billing_date: the first month not paid yet. */
    next_billing_date: string;
    /** billing_schedules.last_period: the term's last month, when it has one. */
    last_period?: string | null;
    /** The class's term. A month with no class in it (before it starts, after it ends) isn't open. */
    season_start?: string | null;
    season_end?: string | null;
}
/** Pure: the months still open on `today` (YYYY-MM-DD), oldest first. */
export declare function openMonths(plan: MonthlyPlanDates, today: string): string[];
/**
 * True when the studio collects this family's months itself, so nobody is charged by themselves:
 * the studio takes no cards (or has them switched off), or the first payment was recorded by hand
 * and no card was saved since. Everyone else is charged each month, and is told when that fails.
 */
export declare function collectsByHand(input: {
    studioTakesCards: boolean;
    hasSavedCard: boolean;
    firstPaymentByHand: boolean;
}): boolean;
export type MonthlyFeeStep = 'notice' | 'first' | 'second';
export type MonthlyReminderStep = Exclude<MonthlyFeeStep, 'notice'>;
/** What has already gone this month: the day the studio heard, and each reminder's day (or null). */
export interface MonthlyRemindersSent {
    notice: string | null;
    first: string | null;
    second: string | null;
}
export declare const NOTHING_SENT: MonthlyRemindersSent;
/** Pure: the studio's email is due on `day` (when it has not gone this month). */
export declare function monthlyNoticeDue(day: string, days: MonthlyReminderDays): boolean;
/**
 * Pure: the day the next reminder goes, on `today` or later this month, and which one it is; null
 * when this month's last one has gone by. The studio always hears at least a day before a family.
 */
export declare function nextMonthlyReminder(today: string, days: MonthlyReminderDays, sent?: MonthlyRemindersSent): {
    on: string;
    step: MonthlyReminderStep;
} | null;
/** "monthly_fee:<enrolment>:<month>:<step>": each goes once (unique in notification_log). */
export declare function monthlyFeeKey(subject: string, month: string, step: MonthlyFeeStep): string;
/** What the reminder is logged as, and what the studio's email is logged as. */
export declare const MONTHLY_NOTICE_TEMPLATE = "monthly_fee_notice";
/** "February", "January and February"; with the year when the months are not all in this one. */
export declare function monthNames(months: readonly string[], language: Language, today: string): string;
//# sourceMappingURL=monthlyFees.d.ts.map