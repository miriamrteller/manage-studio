/**
 * The January launch offer (owner, approved for launch 31 Dec 2026): ₪149 a month for the first
 * 3 months for studios that start their trial by 31 January, then the normal price. Founding
 * annual is ₪1,788 for year 1. One dated table (JOINING_PRICES) switches at Israel midnight.
 * Run: pnpm -C apps/web test joining-price.test.ts
 */
import { describe, it, expect } from 'vitest';
import {
  FOUNDING_ANNUAL_AGOROT,
  FOUNDING_ANNUAL_LAST_DAY,
  JOINING_PRICE_MONTHS,
  JOINING_PRICES,
  joiningPriceDay,
  joiningPriceEndsOn,
  joiningPriceOn,
  joiningPriceRisesOn,
  joiningPriceRuns,
  launchOfferOverrideAgorot,
  PLAN_PRICE_AGOROT,
  planPaymentAgorot,
  savedPlanCharge,
  studioJoiningPrice,
} from '@shared/platformPlan';

const price = (day: string) => joiningPriceOn(day)?.monthlyAgorot ?? null;

describe('each changeover date', () => {
  it('₪149 to the end of 31 January, the normal price from 1 February', () => {
    expect(price('2026-12-27')).toBe(14_900);
    expect(price('2027-01-31')).toBe(14_900);
    expect(price('2027-02-01')).toBeNull();
    expect(planPaymentAgorot('month')).toBe(PLAN_PRICE_AGOROT.month);
  });

  it('free-until: more free time keeps the price of the day the studio signed up', () => {
    const signedUp = { trialEndsAt: '2027-04-12T20:59:59.000Z', hadPlanBefore: false };
    expect(joiningPriceDay({ today: '2027-04-13', ...signedUp, signupTrialEndsAt: '2027-01-12T10:00:00.000Z' })).toBe('2026-12-29');
    // Without the sign-up end, the later day would have cost the studio its January price.
    expect(joiningPriceDay({ today: '2027-04-13', ...signedUp })).toBe('2027-03-29');
  });

  it('switches at Israel midnight, not UTC midnight', () => {
    // 31 Jan 22:30 UTC is already 1 Feb in Israel (UTC+2 in winter).
    const day = joiningPriceDay({ today: '2027-02-01', trialEndsAt: new Date(Date.parse('2027-01-31T22:30:00Z') + 14 * 86_400_000).toISOString(), hadPlanBefore: false });
    expect(day).toBe('2027-02-01');
    expect(price(day)).toBeNull();
    const before = joiningPriceDay({ today: '2027-02-01', trialEndsAt: new Date(Date.parse('2027-01-31T21:30:00Z') + 14 * 86_400_000).toISOString(), hadPlanBefore: false });
    expect(before).toBe('2027-01-31');
    expect(price(before)).toBe(14_900);
  });

  it('the price goes up the day after the last day', () => {
    expect(JOINING_PRICES.map(joiningPriceRisesOn)).toEqual(['2027-02-01']);
  });

  it('the table is the January launch offer only, below the normal monthly price', () => {
    expect(JOINING_PRICES).toHaveLength(1);
    expect(JOINING_PRICES[0].monthlyAgorot).toBeLessThan(PLAN_PRICE_AGOROT.month);
    expect(JOINING_PRICE_MONTHS).toBe(3);
    expect(FOUNDING_ANNUAL_AGOROT).toBe(178_800);
    expect(FOUNDING_ANNUAL_LAST_DAY).toBe(JOINING_PRICES[0].lastDay);
  });
});

describe('which day sets the price', () => {
  it('the day the trial started, even when the studio pays later', () => {
    // Trial started 30 January (ends 13 February); pays on 13 February: still ₪149.
    const s = { today: '2027-02-13', trialEndsAt: '2027-02-13T10:00:00.000Z', hadPlanBefore: false, monthlyAmountAgorot: null, joiningPriceUntil: null };
    expect(studioJoiningPrice(s, { live: true })?.monthlyAgorot).toBe(14_900);
  });

  it('a studio that cancels and comes back gets the offer of the day it comes back', () => {
    const s = { today: '2027-01-20', trialEndsAt: '2027-01-20T10:00:00.000Z', hadPlanBefore: true, monthlyAmountAgorot: 14_900, joiningPriceUntil: '2027-04-20' };
    expect(studioJoiningPrice(s, { live: true })?.monthlyAgorot).toBe(14_900);
    expect(studioJoiningPrice({ ...s, today: '2027-02-02' }, { live: true })).toBeNull();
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

describe('the end of the 3 months', () => {
  it('3 payments at the launch price, the 4th at the normal price', () => {
    const until = joiningPriceEndsOn('2027-01-15');
    expect(until).toBe('2027-04-15');
    const sub = { billingInterval: 'month' as const, monthlyAmountAgorot: 14_900, joiningPriceUntil: until };
    expect(savedPlanCharge(sub, '2027-03-15')).toEqual({ interval: 'month', overrideAgorot: 14_900, joiningEnded: false });
    expect(savedPlanCharge(sub, '2027-04-15')).toEqual({ interval: 'month', overrideAgorot: null, joiningEnded: true });
    expect(planPaymentAgorot('month', { overrideAgorot: savedPlanCharge(sub, '2027-04-15').overrideAgorot })).toBe(PLAN_PRICE_AGOROT.month);
  });

  it('a month-end start keeps to the month (31 Jan + 3 → 30 Apr)', () => {
    expect(joiningPriceEndsOn('2027-01-31')).toBe('2027-04-30');
  });

  it('founding annual lasts a year, then the normal yearly price', () => {
    const until = joiningPriceEndsOn('2027-01-15', 'year');
    expect(until).toBe('2028-01-15');
    const sub = { billingInterval: 'year' as const, monthlyAmountAgorot: FOUNDING_ANNUAL_AGOROT, joiningPriceUntil: until };
    expect(savedPlanCharge(sub, '2027-06-15')).toEqual({ interval: 'year', overrideAgorot: FOUNDING_ANNUAL_AGOROT, joiningEnded: false });
    expect(savedPlanCharge(sub, '2028-01-15')).toEqual({ interval: 'year', overrideAgorot: null, joiningEnded: true });
    expect(launchOfferOverrideAgorot('year', JOINING_PRICES[0])).toBe(FOUNDING_ANNUAL_AGOROT);
  });

  it('runs until the day before it ends', () => {
    expect(joiningPriceRuns('2027-04-15', '2027-04-14')).toBe(true);
    expect(joiningPriceRuns('2027-04-15', '2027-04-15')).toBe(false);
    expect(joiningPriceRuns(null, '2027-01-01')).toBe(false);
  });

  it('a plan with no joining price is untouched', () => {
    expect(savedPlanCharge({ billingInterval: 'year', monthlyAmountAgorot: null }, '2027-06-01')).toEqual({ interval: 'year', overrideAgorot: null, joiningEnded: false });
  });
});
