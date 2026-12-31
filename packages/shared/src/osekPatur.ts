/**
 * How close a studio is to the yearly osek patur limit (owner, 31 Dec 2026): the limit itself, the
 * pace, and when to warn. Finance, Home and the email at 70% all read osekPaturState(), so they
 * always say the same thing. Pure.
 *
 * What counts: money received this year in the studio's time zone, after refunds and before
 * expenses (get_osek_patur_year), plus what the studio says it was paid outside OpalSwift. A guide:
 * the accountant has the exact turnover. [[ACCOUNTANT: confirm]] (item A4 of the lawyer list).
 */
import { currencyOf } from './currency.js';
import type { OwedItem } from './owed.js';
import { addStudioDays } from './studioTime.js';

/**
 * The limit of each year, copied from the Tax Authority's page below on the day it was read. The
 * page has no data feed. When a new year's number is published, add its line here, only from that
 * page; until then the last one is used, and the screen says so.
 */
export const OSEK_PATUR_LIMITS: ReadonlyArray<{ year: number; limitMinor: number; checkedOn: string }> = [
  { year: 2026, limitMinor: 12_283_300, checkedOn: '2026-12-31' },
];

export const OSEK_PATUR_SOURCES = {
  /** Tax Authority: amounts and rates in VAT, the yearly limit. */
  limit: 'https://www.gov.il/he/pages/vat-rate-amount-new',
  /** Tax Authority: the VAT guide for new businesses. */
  guide: 'https://www.gov.il/he/pages/vat-to-the-new-dealer',
  /** VAT Law, sections 1 and 59: the National Insurance Institute's copy, with its updates. */
  law: 'https://www.btl.gov.il/Laws1/00_0022_000000.pdf',
} as const;

/** The email goes, and the first warning shows, at this share of the limit; "very close" at the next. */
export const OSEK_PATUR_CLOSE_PERCENT = 70;
export const OSEK_PATUR_SOON_PERCENT = 90;
/** The first warning also shows when the pace passes the limit within this many months. */
const WARN_MONTHS_AHEAD = 3;
/** An average needs two whole months behind it before it says anything about the year. */
const PACE_AFTER_MONTHS = 2;

/** From quiet to loud. Hiding one hides the quieter ones too; a louder one shows again. */
export const OSEK_PATUR_STEPS = ['calm', 'close', 'soon', 'over'] as const;
export type OsekPaturStep = (typeof OSEK_PATUR_STEPS)[number];

export interface OsekPaturYear {
  /** The studio's calendar date (YYYY-MM-DD). */
  today: string;
  /** Received in each month of the year so far, January first, after refunds. */
  months: readonly number[];
  /** What the studio says it was paid this year outside OpalSwift. */
  elsewhereMinor: number;
  /** What clients owe now. 0 when it isn't known. */
  owedMinor?: number;
}

export interface OsekPaturMonth {
  /** 1 to 12. */
  month: number;
  /** The year's total by the end of the month (or by today); null for a month still to come. */
  receivedMinor: number | null;
  /** The same at this pace, from this month on; null when there is no pace, or the month is over. */
  paceMinor: number | null;
}

export interface OsekPaturState {
  year: number;
  limitMinor: number;
  /** The year the limit is of: an earlier one until the new number is added. */
  limitYear: number;
  limitCheckedOn: string;
  totalMinor: number;
  /** Still free under the limit, never below 0. */
  leftMinor: number;
  /** Whole percent of the limit, rounded down. */
  percent: number;
  step: OsekPaturStep;
  /**
   * The average, null in the first months or with nothing received. `fromMonth` is where it starts:
   * the first month with money here, or January.
   */
  pace: { fromMonth: number; passesInMonth: number | null; yearEndMinor: number } | null;
  months: OsekPaturMonth[];
  /** The month the running total passes the limit, received or at this pace. */
  passesInMonth: number | null;
}

export function osekPaturLimit(year: number): (typeof OSEK_PATUR_LIMITS)[number] {
  const known = OSEK_PATUR_LIMITS.filter((l) => l.year <= year);
  return known.reduce((a, b) => (b.year > a.year ? b : a), known[0] ?? OSEK_PATUR_LIMITS[0]);
}

const DAY_MS = 86_400_000;
/** Whole days from one date to another. */
const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / DAY_MS);
const firstOf = (year: number, month: number) => `${year}-${String(month).padStart(2, '0')}-01`;
/** Months past December run into the next year. */
const lastOf = (year: number, month: number) => addStudioDays(month >= 12 ? firstOf(year + 1, month - 11) : firstOf(year, month + 1), -1);

export function osekPaturState(input: OsekPaturYear): OsekPaturState {
  const year = Number(input.today.slice(0, 4));
  const thisMonth = Number(input.today.slice(5, 7));
  const limit = osekPaturLimit(year);
  const byMonth = Array.from({ length: 12 }, (_, i) => (i < thisMonth ? input.months[i] ?? 0 : 0));
  // Money given back for last year can make a new year start below zero: shown as nothing yet.
  const totalMinor = Math.max(0, byMonth.reduce((a, b) => a + b, 0) + input.elsewhereMinor);
  const over = totalMinor > limit.limitMinor;

  // Two averages, and the faster one counts, so a warning is never lost: everything since 1 January,
  // and what came in here since its first month (a studio that started, or joined, during the year).
  const hereMinor = totalMinor - input.elsewhereMinor;
  const firstPaid = byMonth.findIndex((m) => m > 0) + 1;
  const average = (minor: number, fromMonth: number) => ({ minor, fromMonth, days: daysBetween(firstOf(year, fromMonth), input.today) + 1 });
  const averages = [average(totalMinor, 1), ...(firstPaid > 1 ? [average(hereMinor, firstPaid)] : [])].filter(
    // Before the first month with money, January's average is only a slower one: it says nothing yet.
    (a) => a.minor > 0 && thisMonth - a.fromMonth >= PACE_AFTER_MONTHS && (a.fromMonth === firstPaid || input.elsewhereMinor > 0),
  );
  const fastest = averages.length ? averages.reduce((a, b) => (b.minor * a.days > a.minor * b.days ? b : a)) : null;
  const at = (day: string) => Math.round(totalMinor + (fastest ? (fastest.minor * daysBetween(input.today, day)) / fastest.days : 0));

  let passesOn: string | null = null;
  if (fastest && !over) {
    // The first day the total is over the limit, and not only at it.
    const days = Math.floor(((limit.limitMinor - totalMinor) * fastest.days) / fastest.minor) + 1;
    const day = addStudioDays(input.today, days);
    if (day <= `${year}-12-31`) passesOn = day;
  }
  const pace = fastest
    ? { fromMonth: fastest.fromMonth, passesInMonth: passesOn ? Number(passesOn.slice(5, 7)) : null, yearEndMinor: at(`${year}-12-31`) }
    : null;

  // Money from elsewhere is spread evenly over the days so far.
  const sinceNewYear = daysBetween(firstOf(year, 1), input.today) + 1;
  let running = 0;
  const months = byMonth.map((received, i): OsekPaturMonth => {
    const month = i + 1;
    running += received;
    if (month > thisMonth) return { month, receivedMinor: null, paceMinor: fastest ? at(lastOf(year, month)) : null };
    if (month === thisMonth) return { month, receivedMinor: totalMinor, paceMinor: fastest ? at(lastOf(year, month)) : null };
    const share = Math.round((input.elsewhereMinor * (daysBetween(firstOf(year, 1), lastOf(year, month)) + 1)) / sinceNewYear);
    return { month, receivedMinor: Math.max(0, running + share), paceMinor: null };
  });
  const passedIn = months.find((m) => m.receivedMinor !== null && m.receivedMinor > limit.limitMinor)?.month ?? null;

  const passesSoon = passesOn !== null && passesOn <= monthsAhead(input.today, WARN_MONTHS_AHEAD);
  const step: OsekPaturStep = over
    ? 'over'
    : reaches(totalMinor, limit.limitMinor, OSEK_PATUR_SOON_PERCENT) || totalMinor + (input.owedMinor ?? 0) > limit.limitMinor
      ? 'soon'
      : reaches(totalMinor, limit.limitMinor, OSEK_PATUR_CLOSE_PERCENT) || passesSoon
        ? 'close'
        : 'calm';

  return {
    year,
    limitMinor: limit.limitMinor,
    limitYear: limit.year,
    limitCheckedOn: limit.checkedOn,
    totalMinor,
    leftMinor: Math.max(0, limit.limitMinor - totalMinor),
    percent: Math.floor((totalMinor * 100) / limit.limitMinor),
    step,
    pace,
    months,
    passesInMonth: over ? passedIn : pace?.passesInMonth ?? null,
  };
}

const reaches = (totalMinor: number, limitMinor: number, percent: number) => totalMinor * 100 >= limitMinor * percent;

/** The same day this many months on, or that month's last day. */
function monthsAhead(day: string, months: number): string {
  const year = Number(day.slice(0, 4));
  const month = Number(day.slice(5, 7)) + months;
  const last = lastOf(year, month);
  const same = `${last.slice(0, 8)}${day.slice(8)}`;
  return same < last ? same : last;
}

/**
 * What clients owe that can still be paid this year: in shekels, and not due only next year. An item
 * with no due date can be paid any day.
 */
export function osekPaturOwed(items: ReadonlyArray<Pick<OwedItem, 'amountMinor' | 'currency' | 'dueDate'>>, year: number): number {
  return items
    .filter((i) => currencyOf(i.currency) === 'ILS' && (!i.dueDate || i.dueDate.slice(0, 10) <= `${year}-12-31`))
    .reduce((sum, i) => sum + i.amountMinor, 0);
}

/** The studio pressed "Hide for now" on this warning, or on a louder one. */
export function osekPaturHidden(step: OsekPaturStep, hiddenStep: string | null | undefined): boolean {
  return OSEK_PATUR_STEPS.indexOf(hiddenStep as OsekPaturStep) >= OSEK_PATUR_STEPS.indexOf(step);
}

/** The warning's own heading, as a key under osek_patur.title (Finance, Home and the email). */
export function osekPaturTitle(state: Pick<OsekPaturState, 'step' | 'passesInMonth'>): 'calm' | 'pace' | 'close' | 'soon' | 'over' {
  if (state.step !== 'close') return state.step;
  return state.passesInMonth ? 'pace' : 'close';
}

/** The email at 70% is due. */
export function osekPaturEmailDue(state: Pick<OsekPaturState, 'totalMinor' | 'limitMinor'>): boolean {
  return reaches(state.totalMinor, state.limitMinor, OSEK_PATUR_CLOSE_PERCENT);
}

/** What the email is written down as (platform_studio_email_sends.tip): once a year for each studio. */
export const osekPaturEmailKey = (year: number) => `osek_patur_${year}`;

/** A studio this is for: an osek patur that works in shekels. */
export function isOsekPaturStudio(status: string | null | undefined, currency: string | null | undefined): boolean {
  return status === 'osek_patur' && currencyOf(currency) === 'ILS';
}

/** "August", in the reader's language. */
export function osekPaturMonthName(month: number, locale: string, style: 'long' | 'short' = 'long'): string {
  return new Intl.DateTimeFormat(locale, { month: style, timeZone: 'UTC' }).format(new Date(Date.UTC(2026, month - 1, 15)));
}
