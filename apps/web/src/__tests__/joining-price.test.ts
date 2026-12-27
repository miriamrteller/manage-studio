/**
 * The joining price (owner, 26 Dec 2026): ₪99 a month for studios that start their trial by
 * 31 January, ₪149 in February, ₪189 in March, then the normal price. Kept for 12 months from
 * the first payment, monthly only. One dated table (JOINING_PRICES) switches at Israel midnight.
 * Run: pnpm -C apps/web test joining-price.test.ts
 */
import { describe, it, expect } from 'vitest';
import {
  JOINING_PRICES,
  joiningPriceDay,
  joiningPriceEndsOn,
  joiningPriceOn,
  joiningPriceRisesOn,
  joiningPriceRuns,
  PLAN_PRICE_AGOROT,
  planPaymentAgorot,
  savedPlanCharge,
  studioJoiningPrice,
} from '@shared/platformPlan';

const price = (day: string) => joiningPriceOn(day)?.monthlyAgorot ?? null;

describe('each changeover date', () => {
  it('₪99 to the end of 31 January, ₪149 from 1 February', () => {
    expect(price('2026-12-27')).toBe(9_900);
    expect(price('2027-01-31')).toBe(9_900);
    expect(price('2027-02-01')).toBe(14_900);
  });

  it('₪149 to the end of 28 February, ₪189 from 1 March', () => {
    expect(price('2027-02-28')).toBe(14_900);
    expect(price('2027-03-01')).toBe(18_900);
  });

  it('₪189 to the end of 31 March, the normal price from 1 April', () => {
    expect(price('2027-03-31')).toBe(18_900);
    expect(price('2027-04-01')).toBeNull();
    expect(planPaymentAgorot('month')).toBe(PLAN_PRICE_AGOROT.month);
  });

  it('switches at Israel midnight, not UTC midnight', () => {
    // 31 Jan 22:30 UTC is already 1 Feb in Israel (UTC+2 in winter).
    const day = joiningPriceDay({ today: '2027-02-01', trialEndsAt: new Date(Date.parse('2027-01-31T22:30:00Z') + 14 * 86_400_000).toISOString(), hadPlanBefore: false });
    expect(day).toBe('2027-02-01');
    expect(price(day)).toBe(14_900);
    const before = joiningPriceDay({ today: '2027-02-01', trialEndsAt: new Date(Date.parse('2027-01-31T21:30:00Z') + 14 * 86_400_000).toISOString(), hadPlanBefore: false });
    expect(before).toBe('2027-01-31');
  });

  it('the price goes up the day after each last day', () => {
    expect(JOINING_PRICES.map(joiningPriceRisesOn)).toEqual(['2027-02-01', '2027-03-01', '2027-04-01']);
  });

  it('the table runs in date order and only goes up', () => {
    for (let i = 1; i < JOINING_PRICES.length; i += 1) {
      expect(JOINING_PRICES[i].lastDay > JOINING_PRICES[i - 1].lastDay).toBe(true);
      expect(JOINING_PRICES[i].monthlyAgorot).toBeGreaterThan(JOINING_PRICES[i - 1].monthlyAgorot);
    }
    expect(JOINING_PRICES.at(-1)!.monthlyAgorot).toBeLessThan(PLAN_PRICE_AGOROT.month);
  });
});

describe('which day sets the price', () => {
  it('the day the trial started, even when the studio pays later', () => {
    // Trial started 30 January (ends 13 February); pays on 13 February: still ₪99.
    const s = { today: '2027-02-13', trialEndsAt: '2027-02-13T10:00:00.000Z', hadPlanBefore: false, monthlyAmountAgorot: null, joiningPriceUntil: null };
    expect(studioJoiningPrice(s, { live: true })?.monthlyAgorot).toBe(9_900);
  });

  it('a studio that cancels and comes back gets the price of the day it comes back', () => {
    const s = { today: '2027-03-05', trialEndsAt: '2027-01-20T10:00:00.000Z', hadPlanBefore: true, monthlyAmountAgorot: 9_900, joiningPriceUntil: '2028-01-20' };
    expect(studioJoiningPrice(s, { live: true })?.monthlyAgorot).toBe(18_900);
    expect(studioJoiningPrice({ ...s, today: '2027-04-02' }, { live: true })).toBeNull();
  });

  it('a price the platform owner set for one studio wins', () => {
    const s = { today: '2027-01-02', trialEndsAt: '2027-01-15T10:00:00.000Z', hadPlanBefore: false, monthlyAmountAgorot: 5_000, joiningPriceUntil: null };
    expect(studioJoiningPrice(s, { live: true })).toBeNull();
  });

  it('no joining price while prices are not live (₪1 tests)', () => {
    const s = { today: '2027-01-02', trialEndsAt: '2027-01-15T10:00:00.000Z', hadPlanBefore: false, monthlyAmountAgorot: null, joiningPriceUntil: null };
    expect(studioJoiningPrice(s, { live: false })).toBeNull();
  });
});

describe('the end of the 12 months', () => {
  it('12 payments at the joining price, the 13th at the normal price', () => {
    const until = joiningPriceEndsOn('2027-01-15');
    expect(until).toBe('2028-01-15');
    const sub = { billingInterval: 'month' as const, monthlyAmountAgorot: 9_900, joiningPriceUntil: until };
    expect(savedPlanCharge(sub, '2027-12-15')).toEqual({ interval: 'month', overrideAgorot: 9_900, joiningEnded: false });
    expect(savedPlanCharge(sub, '2028-01-15')).toEqual({ interval: 'month', overrideAgorot: null, joiningEnded: true });
    expect(planPaymentAgorot('month', { overrideAgorot: savedPlanCharge(sub, '2028-01-15').overrideAgorot })).toBe(PLAN_PRICE_AGOROT.month);
  });

  it('a month-end start keeps to the month (31 Jan → 31 Jan next year)', () => {
    expect(joiningPriceEndsOn('2027-01-31')).toBe('2028-01-31');
  });

  it('monthly only while it runs, even if a yearly switch was waiting', () => {
    const sub = { billingInterval: 'month' as const, pendingInterval: 'year' as const, monthlyAmountAgorot: 9_900, joiningPriceUntil: '2028-01-15' };
    expect(savedPlanCharge(sub, '2027-06-15').interval).toBe('month');
    expect(savedPlanCharge(sub, '2028-01-15').interval).toBe('year');
  });

  it('runs until the day before it ends', () => {
    expect(joiningPriceRuns('2028-01-15', '2028-01-14')).toBe(true);
    expect(joiningPriceRuns('2028-01-15', '2028-01-15')).toBe(false);
    expect(joiningPriceRuns(null, '2027-01-01')).toBe(false);
  });

  it('a plan with no joining price is untouched', () => {
    expect(savedPlanCharge({ billingInterval: 'year', monthlyAmountAgorot: null }, '2027-06-01')).toEqual({ interval: 'year', overrideAgorot: null, joiningEnded: false });
  });
});
