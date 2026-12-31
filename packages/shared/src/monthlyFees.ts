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
import { copyIn } from './i18n/copy.js';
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

/** The first month (YYYY-MM) with a class in it: a term starting on Sunday 31 January has its first Wednesday class in February. */
export function firstClassMonth(termStart: string, dayOfWeek?: number | null): string {
  const start = termStart.slice(0, 10);
  if (dayOfWeek == null) return start.slice(0, 7);
  const wait = (dayOfWeek - new Date(`${start}T12:00:00Z`).getUTCDay() + 7) % 7;
  return addStudioDays(start, wait).slice(0, 7);
}

/** A term's months: its first with a class, and its last. */
export interface TermMonths {
  from: string;
  to: string | null;
}

/** Pure: the month has a class in one of the terms (always, for a class without terms). */
export function hasClassIn(terms: readonly TermMonths[], month: string): boolean {
  return terms.length === 0 || terms.some((term) => month >= term.from && (!term.to || month <= term.to));
}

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
export function paidAhead(input: {
  money: readonly MonthMoney[];
  terms: readonly TermMonths[];
  /** What a usual month costs. */
  monthCostMinor: number;
  planMonth: string;
  /** The first payment: the month it came in, and the one it is written under (null when none is). */
  first: { month: string; period: string | null } | null;
  /** The first month with a class of the term they joined. */
  joinedFrom: string | null;
}): { minor: number; firstPaysJoinedMonth: boolean } {
  const { money, terms, monthCostMinor, first, joinedFrom } = input;
  const madeFor = [input.planMonth, ...money.map((m) => m.period).filter((p) => p !== first?.period)].sort()[0];
  const firstPaysJoinedMonth = !!first && !!joinedFrom && first.month < joinedFrom && madeFor <= joinedFrom;
  const whole = (m: MonthMoney) => (m.keptMinor >= m.dueMinor ? monthCostMinor + m.keptMinor - m.dueMinor : Math.max(0, m.keptMinor));
  const above = (m: MonthMoney) => Math.max(0, m.keptMinor - m.dueMinor);
  let minor = firstPaysJoinedMonth && !money.some((m) => m.period === first?.period) ? monthCostMinor : 0;
  for (const m of money) {
    const counted = m.period === first?.period ? !firstPaysJoinedMonth : hasClassIn(terms, m.period);
    minor += counted ? above(m) : whole(m);
  }
  return { minor, firstPaysJoinedMonth };
}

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
export function openMonths(plan: MonthlyPlanDates, today: string): string[] {
  const first = dueMonth(plan.next_billing_date);
  if (first < MONTHLY_FEES_FROM) return [];
  const last = [today.slice(0, 7), plan.last_period || null].filter((m): m is string => !!m).sort()[0];
  const months: string[] = [];
  for (let month = first; month <= last && months.length < 24; month = nextMonthOf(month)) {
    if (hasClassIn(plan.terms ?? [], month)) months.push(month);
  }
  return months;
}

/**
 * Pure: what is left of each open month once money paid above another month's cost is taken off,
 * oldest month first (300 paid at once for a class of 100 a month pays three months).
 */
export function leftAfterPaidAhead(months: readonly string[], amounts: readonly number[], paidAheadMinor: number): Array<{ month: string; left: number }> {
  let ahead = Math.max(0, paidAheadMinor);
  return months.flatMap((month, i) => {
    const used = Math.min(ahead, amounts[i]);
    ahead -= used;
    return amounts[i] - used > 0 ? [{ month, left: amounts[i] - used }] : [];
  });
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
  const names = months.map((m) => formatCalendarMonth(m, language, withYear));
  if (names.length <= 1) return names[0] ?? '';
  return copyIn(language)('lead_share.and_join', { rest: names.slice(0, -1).join(', '), last: names[names.length - 1] });
}

function formatCalendarMonth(month: string, language: Language, withYear: boolean): string {
  return new Date(`${month}-15T12:00:00Z`).toLocaleDateString(localeFor(language), {
    month: 'long',
    ...(withYear ? { year: 'numeric' } : {}),
    timeZone: 'UTC',
  });
}
