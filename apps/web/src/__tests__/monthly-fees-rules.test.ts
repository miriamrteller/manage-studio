/**
 * Monthly class fees: which months are open, and on which days the studio and the families hear
 * (owner yes, 31 Dec 2026, on the drawing "Monthly payment reminders").
 * Run: pnpm -C apps/web test monthly-fees-rules.test.ts
 */
import { describe, expect, it } from 'vitest';
import {
  collectsByHand,
  firstDayChoices,
  firstClassMonth,
  paidAhead,
  leftAfterPaidAhead,
  monthlyReminderDays,
  monthlyReminderDaysOk,
  monthNames,
  nextMonthlyReminder,
  openMonths,
  secondDayChoices,
} from '@shared/monthlyFees';
import { daysWithFirst } from '@/features/notifications-admin/components/MonthlyReminderDaysField';

const DAYS = [5, 15] as const;
const sent = (over: Partial<{ notice: string; first: string; second: string }> = {}) => ({ notice: null, first: null, second: null, ...over });

describe('the months still open', () => {
  it('is every month from the first one not paid to today', () => {
    expect(openMonths({ next_billing_date: '2027-02-01' }, '2027-02-01')).toEqual(['2027-02']);
    expect(openMonths({ next_billing_date: '2027-01-01' }, '2027-03-09')).toEqual(['2027-01', '2027-02', '2027-03']);
    expect(openMonths({ next_billing_date: '2027-12-01' }, '2028-01-02')).toEqual(['2027-12', '2028-01']);
  });
  it('is none when this month is paid (the plan stands on the next one)', () => {
    expect(openMonths({ next_billing_date: '2027-03-01' }, '2027-02-28')).toEqual([]);
  });
  it('leaves alone a plan standing on a month from before OpalSwift followed monthly fees', () => {
    expect(openMonths({ next_billing_date: '2026-11-01' }, '2027-02-10')).toEqual([]);
  });
  it('never asks for a month without the class: before the term, after it, between two, or past the last payment', () => {
    const plan = { next_billing_date: '2027-01-01' };
    expect(openMonths({ ...plan, terms: [{ from: '2027-02', to: null }] }, '2027-03-01')).toEqual(['2027-02', '2027-03']);
    expect(openMonths({ ...plan, terms: [{ from: '2026-09', to: '2027-02' }] }, '2027-06-01')).toEqual(['2027-01', '2027-02']);
    expect(openMonths({ ...plan, last_period: '2027-01' }, '2027-06-01')).toEqual(['2027-01']);
    // The class moved to its next term: what is open from the old one still is, the summer never was.
    const terms = [{ from: '2027-09', to: '2028-06' }, { from: '2026-10', to: '2027-06' }];
    expect(openMonths({ next_billing_date: '2027-05-01', terms }, '2027-09-02')).toEqual(['2027-05', '2027-06', '2027-09']);
  });
  it('knows the first month with a class in it', () => {
    expect(firstClassMonth('2027-01-31', 3)).toBe('2027-02');
    expect(firstClassMonth('2027-01-31', 0)).toBe('2027-01');
    expect(firstClassMonth('2027-01-31')).toBe('2027-01');
  });
  it('a first payment before there was a class pays the first month, once', () => {
    const base = { money: [], terms: [{ from: '2027-01', to: '2027-06' }], monthCostMinor: 100, joinedFrom: '2027-01', first: { month: '2026-12', period: null } };
    // The older plan stands on the month it paid; a newer one, or a term's own plan, starts after it.
    expect(paidAhead({ ...base, planMonth: '2027-01' })).toEqual({ minor: 100, firstPaysJoinedMonth: true });
    expect(paidAhead({ ...base, planMonth: '2027-02' })).toEqual({ minor: 0, firstPaysJoinedMonth: false });
    expect(paidAhead({ ...base, planMonth: '2027-01', first: { month: '2027-01', period: null } }).minor).toBe(0);
    expect(paidAhead({ ...base, planMonth: '2027-01', joinedFrom: null }).minor).toBe(0);
    // A first payment at a discount still pays the whole month.
    const cheaper = { period: '2026-12', keptMinor: 50, dueMinor: 50 };
    expect(paidAhead({ ...base, planMonth: '2027-01', money: [cheaper], first: { month: '2026-12', period: '2026-12' } }).minor).toBe(100);
    // Half of it paid: half of it counts.
    expect(paidAhead({ ...base, planMonth: '2027-01', money: [{ ...cheaper, dueMinor: 100 }], first: { month: '2026-12', period: '2026-12' } }).minor).toBe(50);
  });
  it('money paid above one month pays the next, oldest first', () => {
    expect(leftAfterPaidAhead(['2027-02', '2027-03'], [100, 100], 150)).toEqual([{ month: '2027-03', left: 50 }]);
    expect(leftAfterPaidAhead(['2027-02'], [100], 0)).toEqual([{ month: '2027-02', left: 100 }]);
    expect(leftAfterPaidAhead(['2027-02'], [100], -5)).toEqual([{ month: '2027-02', left: 100 }]);
    expect(leftAfterPaidAhead(['2027-02'], [100], 900)).toEqual([]);
  });
});

describe('who the studio collects from itself', () => {
  it('everyone when the studio takes no cards; else families who paid by hand and saved no card', () => {
    expect(collectsByHand({ studioTakesCards: false, hasSavedCard: true, firstPaymentByHand: false })).toBe(true);
    expect(collectsByHand({ studioTakesCards: true, hasSavedCard: false, firstPaymentByHand: true })).toBe(true);
    expect(collectsByHand({ studioTakesCards: true, hasSavedCard: true, firstPaymentByHand: true })).toBe(false);
    expect(collectsByHand({ studioTakesCards: true, hasSavedCard: false, firstPaymentByHand: false })).toBe(false);
  });
});

describe('the days', () => {
  it('February: the studio on the 3rd, families on the 5th and the 15th', () => {
    // The studio hears on 3 Feb, so nothing goes to a family before the 5th.
    expect(nextMonthlyReminder('2027-02-01', DAYS)).toEqual({ on: '2027-02-05', step: 'first' });
    expect(nextMonthlyReminder('2027-02-05', DAYS, sent({ notice: '2027-02-03' }))).toEqual({ on: '2027-02-05', step: 'first' });
    expect(nextMonthlyReminder('2027-02-06', DAYS, sent({ notice: '2027-02-03', first: '2027-02-05' }))).toEqual({ on: '2027-02-15', step: 'second' });
    expect(nextMonthlyReminder('2027-02-15', DAYS, sent({ notice: '2027-02-03', first: '2027-02-05', second: '2027-02-15' }))).toBeNull();
  });
  it('never the same day the studio hears, also when it hears late', () => {
    expect(nextMonthlyReminder('2027-02-05', DAYS)).toEqual({ on: '2027-02-07', step: 'first' }); // 6 Feb is Shabbat
    expect(nextMonthlyReminder('2027-02-05', DAYS, sent({ notice: '2027-02-05' }))).toEqual({ on: '2027-02-07', step: 'first' });
  });
  it('waits after Shabbat and holidays', () => {
    // 15 May 2027 is a Saturday.
    expect(nextMonthlyReminder('2027-05-15', DAYS, sent({ notice: '2027-05-03', first: '2027-05-05' }))).toEqual({ on: '2027-05-16', step: 'second' });
    // Rosh Hashanah: Saturday 2 and Sunday 3 October 2027 are its two days.
    const next = nextMonthlyReminder('2027-10-01', DAYS);
    expect(next?.step).toBe('first');
    expect(next!.on >= '2027-10-05').toBe(true);
  });
  it('a day nobody ran is caught up within 5 days, never in the next month', () => {
    expect(nextMonthlyReminder('2027-02-08', DAYS, sent({ notice: '2027-02-03' }))).toEqual({ on: '2027-02-08', step: 'first' });
    expect(nextMonthlyReminder('2027-02-11', DAYS, sent({ notice: '2027-02-03' }))).toEqual({ on: '2027-02-15', step: 'second' });
    expect(nextMonthlyReminder('2027-02-21', DAYS, sent({ notice: '2027-02-03' }))).toBeNull();
  });
  it('at most two in every month of a year, never on Shabbat, and always after the studio', () => {
    for (const days of [DAYS, [3, 8], [20, 28]] as const) {
      for (let month = 1; month <= 12; month += 1) {
        const log = sent();
        const went: string[] = [];
        for (let d = 1; d <= new Date(Date.UTC(2027, month, 0)).getUTCDate(); d += 1) {
          const today = `2027-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
          const next = nextMonthlyReminder(today, days, log);
          if (!log.notice && next) {
            // The studio hears on the first day its email is due (monthlyNoticeDue is tested through the run).
            const probe = nextMonthlyReminder(today, days, { ...log, notice: today });
            if (d >= days[0] - 2 && probe && new Date(`${today}T12:00:00Z`).getUTCDay() !== 6) (log as { notice: string | null }).notice = today;
            continue;
          }
          if (next?.on === today) {
            went.push(today);
            (log as Record<string, string | null>)[next.step] = today;
          }
        }
        // The usual days never lose one. A late day before a long holiday can (28 December 2027 is in Hanukkah).
        expect(went.length, `${days} in month ${month}: ${went}`).toBeLessThanOrEqual(2);
        if (days === DAYS) expect(went.length, `month ${month}: ${went}`).toBe(2);
        expect(went.every((day) => new Date(`${day}T12:00:00Z`).getUTCDay() !== 6)).toBe(true);
        expect(went[0] > log.notice!).toBe(true);
      }
    }
  });
});

describe('the setting', () => {
  it('takes only days that work, else the 5th and the 15th', () => {
    expect(monthlyReminderDays([7, 20])).toEqual([7, 20]);
    for (const bad of [null, [], [5], [2, 15], [15, 5], [5, 9], [5, 29], ['x', 'y'], 'nonsense']) expect(monthlyReminderDays(bad)).toEqual([5, 15]);
  });
  it('every choice shown can be saved, and a new first day moves the second one when it must', () => {
    for (const first of firstDayChoices()) {
      expect(secondDayChoices(first).length).toBeGreaterThan(0);
      for (const second of secondDayChoices(first)) expect(monthlyReminderDaysOk(first, second)).toBe(true);
      expect(monthlyReminderDaysOk(...daysWithFirst(first, [5, 15]))).toBe(true);
    }
    expect(daysWithFirst(7, [5, 15])).toEqual([7, 15]);
    expect(daysWithFirst(12, [5, 15])).toEqual([12, 17]);
  });
});

describe('the months in words', () => {
  it('names them in both languages, with the year only when they are not all in this one', () => {
    expect(monthNames(['2027-02'], 'en', '2027-02-05')).toBe('February');
    expect(monthNames(['2027-01', '2027-02'], 'en', '2027-02-05')).toBe('January and February');
    expect(monthNames(['2027-01', '2027-02'], 'he', '2027-02-05')).toBe('ינואר ופברואר');
    expect(monthNames(['2027-12', '2028-01'], 'en', '2028-01-05')).toBe('December 2027 and January 2028');
  });
});
