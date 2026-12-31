/**
 * Bug returning-studio-one-period (31 Dec 2026). A studio paused for not paying that came back
 * with a new card was charged the next morning, not straight away, and then one back month
 * every morning until it caught up. Owner: "the outstanding bill needs to be paid right away to
 * unlock the studio, then billed once a month - the outstanding bill should not be more than 1 month".
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { nextChargeAfterPayment } from '@shared/platformPlan';

const TAKBULL = join(__dirname, '../../../../supabase/functions/_shared/payments/takbull');

describe('a returning studio pays one period at most', () => {
  it('on time: the next charge is a period after the one paid for', () => {
    expect(nextChargeAfterPayment('2027-02-03', '2027-01-03', 'month')).toBe('2027-02-03');
    // A retry 3 days late still keeps the studio's own day.
    expect(nextChargeAfterPayment('2027-02-03', '2027-01-06', 'month')).toBe('2027-02-03');
  });
  it('back after a pause: one period paid, then billed a period after that day; paused months are never charged', () => {
    // Declined from 3 Feb, back on 10 Apr: pays the February period now, next on 10 May.
    expect(nextChargeAfterPayment('2027-03-03', '2027-04-10', 'month')).toBe('2027-05-10');
    expect(nextChargeAfterPayment('2028-02-03', '2028-03-10', 'year')).toBe('2029-03-10');
    // Paid on the very day the next period would start: still a period after that day.
    expect(nextChargeAfterPayment('2027-04-10', '2027-04-10', 'month')).toBe('2027-05-10');
  });
  it('every place that moves the next charge on uses the one rule', () => {
    for (const f of ['platform-billing-settle.ts', 'platform-billing-charge.ts']) {
      const src = readFileSync(join(TAKBULL, f), 'utf8');
      expect(src, f).toMatch(/nextChargeAfterPayment\(/);
      expect(src, f).not.toMatch(/next_charge_on: (p\.)?plan\.next/);
    }
  });
  it('a new card pays what is owed straight away', () => {
    const src = readFileSync(join(TAKBULL, 'platform-card-check.ts'), 'utf8');
    expect(src).toMatch(/owedNow/);
    expect(src).toMatch(/runPlatformBilling\(service, \{ tenantId: row\.tenant_id, force: true \}/);
  });
});
