/**
 * Monthly class fees the studio collects itself (owner yes, 31 Dec 2026, on the drawing "Monthly
 * payment reminders"): which months are still open, who is reminded, and on which days.
 *
 * A monthly plan (billing_schedules) stands on the first month not paid yet (next_billing_date)
 * and moves on only when that month is paid. So every month from there to today's is open.
 *
 *   1st             the month's fee is due and shows in Finance › Owed to you
 *   2 days before   the studio gets one email with who will be reminded
 *   first day       the families that still owe get a reminder (5th unless the studio picks another)
 *   second day      a second and last one (15th unless the studio picks another)
 *
 * Nobody is ever taken out of a class by this. Nothing goes on Shabbat or a holiday: it waits for
 * the next working day. Sent by run-auto-emails (supabase/functions/_shared/collections/monthly-fees.ts).
 *
 * Pure: used by the web app and, through email-dist, by the Edge Functions.
 */
import { autoEmailSendDays } from './autoEmails.js';
import { dueMonth } from './classCharge.js';
import { localeFor } from './format.js';
import { joinChildNames } from './leadShare.js';
import { addStudioDays } from './studioTime.js';
import type { Language } from './i18n/languages.js';

/** The switch in tenant_automatic_emails (missing row = on), the words key and the release id. */
export const MONTHLY_REMINDER_KEY = 'monthly_reminder';

/**
 * The first month that counts. Before OpalSwift followed monthly fees, nothing asked a studio to
 * record every month, so a plan still standing on an older month says nothing about who paid:
 * it is left alone until the studio brings it up to date.
 */
export const MONTHLY_FEES_FROM = '2027-01';

/** The days of the month the reminders go, unless the studio picks others. */
export const MONTHLY_REMINDER_DAYS: MonthlyReminderDays = [5, 15];
/** The studio hears this many days before the first reminder. */
export const MONTHLY_NOTICE_DAYS_BEFORE = 2;
/** The first reminder can go from the 3rd (the studio hears on the 1st), the second up to the 28th. */
export const MONTHLY_FIRST_DAY_RANGE = [3, 20] as const;
export const MONTHLY_SECOND_DAY_MAX = 28;
/** At least this many days between the two. */
export const MONTHLY_DAYS_APART = 5;

export type MonthlyReminderDays = readonly [first: number, second: number];

/** True when the two days can be used. */
export function monthlyReminderDaysOk(first: number, second: number): boolean {
  return (
    Number.isInteger(first) &&
    Number.isInteger(second) &&
    first >= MONTHLY_FIRST_DAY_RANGE[0] &&
    first <= MONTHLY_FIRST_DAY_RANGE[1] &&
    second >= first + MONTHLY_DAYS_APART &&
    second <= MONTHLY_SECOND_DAY_MAX
  );
}

/** tenant_automatic_emails.month_days as saved; the usual days when there are none. */
export function monthlyReminderDays(raw: unknown): MonthlyReminderDays {
  const [first, second] = Array.isArray(raw) ? raw.map(Number) : [];
  return monthlyReminderDaysOk(first, second) ? [first, second] : MONTHLY_REMINDER_DAYS;
}

/** The second days that go with a first day, for the setting. */
export function secondDayChoices(first: number): number[] {
  const from = first + MONTHLY_DAYS_APART;
  return Array.from({ length: Math.max(0, MONTHLY_SECOND_DAY_MAX - from + 1) }, (_, i) => from + i);
}

export function firstDayChoices(): number[] {
  const [from, to] = MONTHLY_FIRST_DAY_RANGE;
  return Array.from({ length: to - from + 1 }, (_, i) => from + i);
}

/** The month after a month: 2026-12 → 2027-01. */
export function nextMonthOf(period: string): string {
  const [y, m] = period.split('-').map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
}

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
export function openMonths(plan: MonthlyPlanDates, today: string): string[] {
  const first = dueMonth(plan.next_billing_date);
  if (first < MONTHLY_FEES_FROM) return [];
  const last = [today.slice(0, 7), plan.last_period || null, plan.season_end?.slice(0, 7) || null]
    .filter((m): m is string => !!m)
    .sort()[0];
  const startsIn = plan.season_start?.slice(0, 7) ?? '';
  const months: string[] = [];
  for (let month = first; month <= last && months.length < 24; month = nextMonthOf(month)) {
    if (month >= startsIn) months.push(month);
  }
  return months;
}

/**
 * True when the studio collects this family's months itself, so nobody is charged by themselves:
 * the studio takes no cards (or has them switched off), or the first payment was recorded by hand
 * and no card was saved since. Everyone else is charged each month, and is told when that fails.
 */
export function collectsByHand(input: {
  studioTakesCards: boolean;
  hasSavedCard: boolean;
  firstPaymentByHand: boolean;
}): boolean {
  if (!input.studioTakesCards) return true;
  return !input.hasSavedCard && input.firstPaymentByHand;
}

export type MonthlyFeeStep = 'notice' | 'first' | 'second';
export type MonthlyReminderStep = Exclude<MonthlyFeeStep, 'notice'>;

/** The date of a day in a month: ('2027-02', 5) → 2027-02-05. */
const dayOf = (month: string, day: number) => `${month}-${String(day).padStart(2, '0')}`;

/** Shabbat and holidays: nothing goes out. */
const isWorkingDay = (day: string) => autoEmailSendDays(day).length > 0;

/** A day the run missed is caught up on the next working day, up to this many days late. */
const CATCH_UP_DAYS = 5;
/** A family that got the first reminder late has at least this long before the second. */
const DAYS_BEFORE_SECOND = 3;

/** Pure: the reminder whose day has come on `day`, or null. */
function stepOn(day: string, [first, second]: MonthlyReminderDays): MonthlyReminderStep | null {
  const month = day.slice(0, 7);
  const secondDay = dayOf(month, second);
  const firstDay = dayOf(month, first);
  if (day >= secondDay) return day <= addStudioDays(secondDay, CATCH_UP_DAYS) ? 'second' : null;
  return day >= firstDay && day <= addStudioDays(firstDay, CATCH_UP_DAYS) ? 'first' : null;
}

/** What has already gone this month: the day the studio heard, and each reminder's day (or null). */
export interface MonthlyRemindersSent {
  notice: string | null;
  first: string | null;
  second: string | null;
}
export const NOTHING_SENT: MonthlyRemindersSent = { notice: null, first: null, second: null };

/** Pure: the studio's email is due on `day` (when it has not gone this month). */
export function monthlyNoticeDue(day: string, days: MonthlyReminderDays): boolean {
  return isWorkingDay(day) && day >= addStudioDays(dayOf(day.slice(0, 7), days[0]), -MONTHLY_NOTICE_DAYS_BEFORE);
}

/**
 * Pure: the day the next reminder goes, on `today` or later this month, and which one it is; null
 * when this month's last one has gone by. The studio always hears at least a day before a family.
 */
export function nextMonthlyReminder(
  today: string,
  days: MonthlyReminderDays,
  sent: MonthlyRemindersSent = NOTHING_SENT,
): { on: string; step: MonthlyReminderStep } | null {
  let notice = sent.notice;
  for (let day = today; day.slice(0, 7) === today.slice(0, 7); day = addStudioDays(day, 1)) {
    if (!isWorkingDay(day)) continue;
    const step = stepOn(day, days);
    if (step && notice && notice < day && !sent[step]) {
      if (step === 'first') return { on: day, step };
      if (!sent.first || addStudioDays(sent.first, DAYS_BEFORE_SECOND) <= day) return { on: day, step };
    }
    if (!notice && monthlyNoticeDue(day, days)) notice = day;
  }
  return null;
}

/** "monthly_fee:<enrolment>:<month>:<step>": each goes once (unique in notification_log). */
export function monthlyFeeKey(subject: string, month: string, step: MonthlyFeeStep): string {
  return `monthly_fee:${subject}:${month}:${step}`;
}

/** What the reminder is logged as, and what the studio's email is logged as. */
export const MONTHLY_NOTICE_TEMPLATE = 'monthly_fee_notice';

/** "February", "January and February"; with the year when the months are not all in this one. */
export function monthNames(months: readonly string[], language: Language, today: string): string {
  const withYear = months.some((m) => m.slice(0, 4) !== today.slice(0, 4));
  return joinChildNames(
    months.map((m) => formatCalendarMonth(m, language, withYear)),
    language === 'he',
  );
}

function formatCalendarMonth(month: string, language: Language, withYear: boolean): string {
  return new Date(`${month}-15T12:00:00Z`).toLocaleDateString(localeFor(language), {
    month: 'long',
    ...(withYear ? { year: 'numeric' } : {}),
    timeZone: 'UTC',
  });
}
