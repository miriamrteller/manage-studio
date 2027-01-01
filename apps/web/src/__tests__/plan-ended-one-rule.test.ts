/**
 * When a plan stops (cancelled 29 Dec 2026; declined on every try 31 Dec 2026): one rule, planEndedOn in platformPlan.ts for the
 * app and private.studio_plan_ended_on in the database (supabase/tests/platform-billing/80).
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { FOUNDER_FREE_UNTIL } from '../../../../supabase/functions/_shared/payments/takbull/platform-billing-charge';
import { addDaysToDay, lastBookingDayAfterPlan, lastPlanTryDay, PAUSE_STEP_DAYS, PLAN_RETRY_DAYS, planEndedOn, planEndReason, trialAccess, TRIAL_GRACE_DAYS } from '@shared/platformPlan';

const at = (iso: string) => new Date(iso);
const cancelled = { cancel_at_period_end: true, next_charge_on: '2027-02-03' };

describe('planEndedOn', () => {
  it('a cancelled plan lasts through the day it was promised, in Israel time', () => {
    expect(planEndedOn(cancelled, at('2027-02-03T21:59:00Z'))).toBeNull(); // 23:59 on 3 Feb
    expect(planEndedOn(cancelled, at('2027-02-03T22:00:00Z'))).toBe('2027-02-03'); // midnight
  });
  it('a plan that was not cancelled, or has no payment date, never ends here', () => {
    expect(planEndedOn({ ...cancelled, cancel_at_period_end: false }, at('2028-01-01T10:00:00Z'))).toBeNull();
    expect(planEndedOn({ cancel_at_period_end: true, next_charge_on: null }, at('2028-01-01T10:00:00Z'))).toBeNull();
  });
  // unpaid-plan-kept-for-ever (31 Dec 2026): after 3 declined tries a studio kept everything.
  it('a plan declined on every try stops after the last try, and a new card starts it again', () => {
    const unpaid = { next_charge_on: '2027-02-03', failed_attempts: PLAN_RETRY_DAYS.length };
    expect(lastPlanTryDay('2027-02-03')).toBe('2027-02-10');
    expect(planEndReason(unpaid)).toBe('unpaid');
    expect(planEndedOn(unpaid, at('2027-02-10T10:00:00Z'))).toBeNull();
    expect(planEndedOn(unpaid, at('2027-02-11T10:00:00Z'))).toBe('2027-02-10');
    expect(planEndedOn({ ...unpaid, failed_attempts: 2 }, at('2027-03-01T10:00:00Z'))).toBeNull();
    expect(planEndedOn({ ...unpaid, failed_attempts: 0 }, at('2027-03-01T10:00:00Z'))).toBeNull();
    expect(planEndReason({ ...unpaid, cancel_at_period_end: true })).toBe('cancelled');
  });
  it('free time OpalSwift gave comes first', () => {
    expect(planEndedOn({ ...cancelled, free_until: '2027-03-01' }, at('2027-03-01T10:00:00Z'))).toBeNull();
    expect(planEndedOn({ ...cancelled, free_until: '2027-03-01' }, at('2027-03-02T10:00:00Z'))).toBe('2027-03-01');
    const founder = { cancel_at_period_end: true, next_charge_on: '2026-12-10', founder: true };
    expect(planEndedOn(founder, at('2026-12-31T10:00:00Z'))).toBeNull();
    expect(planEndedOn(founder, at('2027-01-01T10:00:00Z'))).toBe('2026-12-31');
    expect(addDaysToDay('2026-12-31', 1)).toBe(FOUNDER_FREE_UNTIL);
  });
});

describe('trialAccess after a plan: the three gentle steps', () => {
  const s = { trialEndsAt: '2026-12-20T10:00:00Z', hasPlan: true, planEndedOn: '2027-02-03' };
  it('everything works for a week, then no new work, then admin pauses, then bookings', () => {
    expect(PAUSE_STEP_DAYS).toEqual({ newWork: 7, admin: 14, bookings: 28 });
    expect(trialAccess(s, at('2027-02-03T21:59:00Z'))).toBe('unpaid'); // 23:59 on the last day
    expect(trialAccess(s, at('2027-02-10T21:59:00Z'))).toBe('unpaid');
    expect(trialAccess(s, at('2027-02-10T22:00:00Z'))).toBe('limited'); // 11 Feb
    expect(trialAccess(s, at('2027-02-17T21:59:00Z'))).toBe('limited');
    expect(trialAccess(s, at('2027-02-17T22:00:00Z'))).toBe('ended'); // 18 Feb
    expect(lastBookingDayAfterPlan('2027-02-03')).toBe('2027-03-03');
    expect(trialAccess(s, at('2027-03-03T21:59:00Z'))).toBe('ended');
    expect(trialAccess(s, at('2027-03-03T22:00:00Z'))).toBe('bookings_closed'); // 4 Mar
  });
  it('after a trial, the same steps from the moment it ended', () => {
    const trial = { trialEndsAt: '2027-01-10T10:00:00Z', hasPlan: false };
    expect(trialAccess(trial, at('2027-01-10T09:59:00Z'))).toBe('trial');
    expect(trialAccess(trial, at('2027-01-10T10:00:00Z'))).toBe('unpaid');
    expect(trialAccess(trial, at('2027-01-17T10:00:00Z'))).toBe('limited');
    expect(trialAccess(trial, at('2027-01-24T10:00:00Z'))).toBe('ended');
    expect(trialAccess(trial, at('2027-02-07T09:59:00Z'))).toBe('ended');
    expect(trialAccess(trial, at('2027-02-07T10:00:00Z'))).toBe('bookings_closed');
  });
  it('a later "Free until" date keeps the studio open, and its own days count', () => {
    const friend = { ...s, trialEndsAt: '2027-04-01T10:00:00Z' };
    expect(trialAccess(friend, at('2027-03-31T10:00:00Z'))).toBe('trial');
    expect(trialAccess(friend, at('2027-04-02T10:00:00Z'))).toBe('unpaid');
    expect(trialAccess(friend, at('2027-04-16T10:00:00Z'))).toBe('ended');
    expect(trialAccess(friend, at('2027-04-29T10:00:00Z'))).toBe('bookings_closed');
  });
  it('a running plan is open', () => {
    expect(trialAccess({ ...s, planEndedOn: null }, at('2027-06-01T10:00:00Z'))).toBe('open');
  });
});

it('the database gives the same number of booking days and the same founder day', () => {
  const dir = join(__dirname, '../../../../supabase/migrations');
  const last = (re: RegExp) => readdirSync(dir).sort().map((f) => readFileSync(join(dir, f), 'utf8')).filter((x) => re.test(x)).pop() ?? '';
  expect(last(/FUNCTION public\.studio_taking_new_bookings\(/)).toContain(`p.last_day + ${TRIAL_GRACE_DAYS} <`);
  expect(last(/FUNCTION public\.studio_taking_new_bookings\(/)).toContain(`t.trial_ends_at + interval '${TRIAL_GRACE_DAYS} days'`);
  const ended = last(/FUNCTION private\.studio_plan_ended_on\(/);
  expect(ended).toContain("DATE '2026-12-31'");
  expect(ended).toContain(`s.next_charge_on + ${PLAN_RETRY_DAYS[PLAN_RETRY_DAYS.length - 1]} END`);
  expect(ended).toContain(`coalesce(s.failed_attempts, 0) >= ${PLAN_RETRY_DAYS.length}`);
});
