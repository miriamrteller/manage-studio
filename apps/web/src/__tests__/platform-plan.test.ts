/** OpalSwift's own plan (packages/shared/platformPlan.ts): prices, set-up fee and payment dates. */
import { describe, it, expect } from 'vitest';
import {
  helpPartsChargeAgorot,
  helpPartsMakeFullSetup,
  setupChargeAgorot,
  HELP_TOTAL_CAP_AGOROT,
  addMonthsToDay,
  firstPaymentAgorot,
  nextPaymentDay,
  PLAN_PRICE_AGOROT,
  PLAN_YEARLY_PER_MONTH_AGOROT,
  PLAN_YEARLY_SAVING_AGOROT,
  planPaymentAgorot,
  planStartDay,
  setupCharged,
  setupIncluded,
  moreFreeUntil,
  trialAccess,
  trialDaysLeft,
  bookingsCloseAfterTrial,
  TRIAL_GRACE_DAYS,
} from '@shared/platformPlan';

describe('OpalSwift plan prices', () => {
  it('matches the website: ₪229 monthly, ₪199 a month yearly (₪2,388), saving ₪360', () => {
    expect(PLAN_PRICE_AGOROT).toEqual({ month: 22_900, year: 238_800 });
    expect(PLAN_YEARLY_PER_MONTH_AGOROT).toBe(19_900);
    expect(PLAN_YEARLY_SAVING_AGOROT).toBe(36_000);
  });

  it('charges set-up only when ticked, on either plan (no longer free with yearly)', () => {
    expect(setupCharged('month', true)).toBe(true);
    expect(setupCharged('year', true)).toBe(true);
    expect(setupCharged('year', false)).toBe(false);
    expect(setupIncluded('year', false)).toBe(false);
  });

  it('first payment: plan plus set-up when charged', () => {
    expect(firstPaymentAgorot('month', true, { live: true })).toBe(61_900);
    expect(firstPaymentAgorot('month', false, { live: true })).toBe(22_900);
    expect(firstPaymentAgorot('year', true, { live: true })).toBe(277_800);
    expect(firstPaymentAgorot('year', false, { live: true })).toBe(238_800);
  });

  it('charges ₪1 test amounts until prices are live, and a studio\'s own price when set', () => {
    expect(planPaymentAgorot('year', { live: false })).toBe(100);
    expect(firstPaymentAgorot('month', true, { live: false })).toBe(200);
    expect(planPaymentAgorot('month', { live: true, overrideAgorot: 15_000 })).toBe(15_000);
  });
});

describe('OpalSwift plan dates', () => {
  it('starts when the trial ends, if that is later than today', () => {
    expect(planStartDay('2026-12-23', '2027-01-04')).toBe('2027-01-04');
    expect(planStartDay('2026-12-23', '2026-12-01')).toBe('2026-12-23');
    expect(planStartDay('2026-12-23', null)).toBe('2026-12-23');
  });

  it('next payment a month or a year on, the same day of the month', () => {
    expect(nextPaymentDay('2026-12-23', 'month')).toBe('2027-01-23');
    expect(nextPaymentDay('2026-12-23', 'year')).toBe('2027-12-23');
    expect(addMonthsToDay('2027-01-31', 1)).toBe('2027-02-28');
    expect(addMonthsToDay('2028-02-29', 12)).toBe('2029-02-28');
  });

  it('counts whole days left in a trial', () => {
    const now = new Date('2026-12-23T10:00:00Z');
    expect(trialDaysLeft('2027-01-06T10:00:00Z', now)).toBe(14);
    expect(trialDaysLeft('2026-12-23T11:00:00Z', now)).toBe(1);
    expect(trialDaysLeft('2026-12-01T00:00:00Z', now)).toBe(0);
  });
});

describe('trial access', () => {
  const now = new Date('2027-01-10T10:00:00Z');
  it('open without a trial end date or with a plan', () => {
    expect(trialAccess({ trialEndsAt: null, hasPlan: false }, now)).toBe('open');
    expect(trialAccess({ trialEndsAt: '2027-01-01T00:00:00Z', hasPlan: true }, now)).toBe('open');
  });
  it('trial, then the three pause steps (owner, 31 Dec 2026: 7, 14, 28 days), then bookings closed', () => {
    expect(TRIAL_GRACE_DAYS).toBe(28);
    expect(trialAccess({ trialEndsAt: '2027-01-11T00:00:00Z', hasPlan: false }, now)).toBe('trial');
    expect(trialAccess({ trialEndsAt: '2027-01-06T00:00:00Z', hasPlan: false }, now)).toBe('unpaid');
    expect(trialAccess({ trialEndsAt: '2027-01-01T00:00:00Z', hasPlan: false }, now)).toBe('limited');
    expect(trialAccess({ trialEndsAt: '2026-12-20T00:00:00Z', hasPlan: false }, now)).toBe('ended');
    expect(trialAccess({ trialEndsAt: '2026-12-13T00:00:00Z', hasPlan: false }, now)).toBe('bookings_closed');
    expect(bookingsCloseAfterTrial('2027-01-01T00:00:00.000Z')).toBe('2027-01-29T00:00:00.000Z');
  });
});

describe('help never adds up to more than the full set-up (owner, 23 Dec 2026)', () => {
  const live = { live: true };
  it('₪149 a part, then only what is left: ₪149, ₪298, ₪390', () => {
    expect(HELP_TOTAL_CAP_AGOROT).toBe(39_000);
    expect(helpPartsChargeAgorot(['cards'], live)).toBe(14_900);
    expect(helpPartsChargeAgorot(['cards', 'data'], live)).toBe(29_800);
    expect(helpPartsChargeAgorot(['cards', 'data', 'offer'], live)).toBe(39_000);
    // Bought one at a time: the third costs ₪92.
    expect(helpPartsChargeAgorot(['offer'], { ...live, paidForHelpAgorot: 29_800 })).toBe(9_200);
    expect(helpPartsChargeAgorot(['data', 'offer'], { ...live, paidForHelpAgorot: 14_900 })).toBe(24_100);
    // Whatever was paid before (a ₪99 offer part, say), never past ₪390.
    expect(helpPartsChargeAgorot(['data', 'offer'], { ...live, paidForHelpAgorot: 9_900 })).toBe(29_100);
    expect(helpPartsChargeAgorot(['offer'], { ...live, paidForHelpAgorot: 39_000 })).toBe(0);
  });

  it('full set-up after some parts costs only the rest', () => {
    expect(setupChargeAgorot(live)).toBe(39_000);
    expect(setupChargeAgorot({ ...live, paidForHelpAgorot: 14_900 })).toBe(24_100);
    expect(setupChargeAgorot({ ...live, paidForHelpAgorot: 29_800 })).toBe(9_200);
  });

  it('₪1 test amounts while prices are not live', () => {
    expect(helpPartsChargeAgorot(['cards', 'data'], { live: false, paidForHelpAgorot: 38_000 })).toBe(200);
    expect(setupChargeAgorot({ live: false, paidForHelpAgorot: 29_800 })).toBe(100);
  });

  it('all three parts are the full set-up', () => {
    expect(helpPartsMakeFullSetup(['cards', 'data', 'offer'])).toBe(true);
    expect(helpPartsMakeFullSetup(['cards', 'data'])).toBe(false);
  });
});

describe('"3 more months" (Platform → Features, Free until)', () => {
  it('from today on an ordinary trial, from the last free day when the studio already has longer', () => {
    expect(moreFreeUntil('2026-12-29', '2027-01-12')).toBe('2027-03-29');
    expect(moreFreeUntil('2026-12-29', '2027-03-29')).toBe('2027-06-29');
    expect(moreFreeUntil('2026-11-30', '2026-12-10')).toBe('2027-02-28');
  });
});
