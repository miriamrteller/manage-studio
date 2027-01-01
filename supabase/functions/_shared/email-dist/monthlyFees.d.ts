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
/** The first month (YYYY-MM) with a class in it: a term starting on Sunday 31 January has its first Wednesday class in February. */
export declare function firstClassMonth(termStart: string, dayOfWeek?: number | null): string;
/** A term's months: its first with a class, and its last. */
export interface TermMonths {
    from: string;
    to: string | null;
}
/** Pure: the month has a class in one of the terms (always, for a class without terms). */
export declare function hasClassIn(terms: readonly TermMonths[], month: string): boolean;
/** Money kept on one month (enrolment_month_balances, refunds taken off) and what that month cost. */
export interface MonthMoney {
    period: string;
    keptMinor: number;
    dueMinor: number;
}
/**
 * Pure: money that came in and pays months still to come. A payment is always written under the
 * month the plan stands on, so it is counted by amount, not by that month:
 *   - above its month's cost: several months paid at once;
 *   - under a month with no class: paid before the classes started, or for September while the plan
 *     still stands on July;
 *   - the first payment, when it came before there was a class: it pays the classes' first month (as
 *     term prices do). A plan that already starts after that month (ensureMonthlyPlan) counts it.
 */
export declare function paidAhead(input: {
    money: readonly MonthMoney[];
    terms: readonly TermMonths[];
    /** What a usual month costs. */
    monthCostMinor: number;
    planMonth: string;
    /** The first payment: the month it came in, and the one it is written under (null when none is). */
    first: {
        month: string;
        period: string | null;
    } | null;
    /** The first month with a class of the term they joined. */
    joinedFrom: string | null;
}): {
    minor: number;
    firstPaysJoinedMonth: boolean;
};
export interface MonthlyPlanDates {
    /** billing_schedules.next_billing_date: the first month not paid yet. */
    next_billing_date: string;
    /** billing_schedules.last_period: the term's last month, when it has one. */
    last_period?: string | null;
    /**
     * The class's term now and those the pupil was in before. A month in none of them (the summer
     * between two terms) has no class, so it isn't open. No terms: a class open every month.
     */
    terms?: readonly TermMonths[];
}
/** Pure: the months still open on `today` (YYYY-MM-DD), oldest first. */
export declare function openMonths(plan: MonthlyPlanDates, today: string): string[];
/**
 * Pure: what is left of each open month once money paid above another month's cost is taken off,
 * oldest month first (300 paid at once for a class of 100 a month pays three months).
 */
export declare function leftAfterPaidAhead(months: readonly string[], amounts: readonly number[], paidAheadMinor: number): Array<{
    month: string;
    left: number;
}>;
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