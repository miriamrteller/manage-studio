/**
 * Bug 24 Dec 2026 (workflow audit): a failed monthly payment showed in Owed to you "since" its
 * LAST attempt, which moved on each retry, and only when engagements.billing_status was
 * 'past_due', which nothing sets, so it did not show at all. The billing schedule holds the
 * failing state and the date it first failed (migration 20261224170733, SQL test
 * supabase/tests/monthly-first-failed).
 * Run: pnpm -C apps/web test monthly-failed-since-first-failure
 */
import { describe, expect, it } from 'vitest';
import { groupOwedByClient } from '@shared/owed';
import { makeGrowFakeService } from './helpers/growFakeService';
import { loadOwedItems } from '../../../../supabase/functions/_shared/owed/load-owed.ts';

const TENANT = 'tenant-1';
const enrolment = (id: string, schedule: Record<string, unknown> | null) => ({
  id,
  tenant_id: TENANT,
  person_id: `p-${id}`,
  status: 'active',
  billing_status: 'current', // what live rows hold: nothing ever sets 'past_due'
  created_at: '2026-10-01T08:00:00Z',
  updated_at: '2026-12-09T08:00:00Z',
  discount_minor: 0,
  first_discount_minor: 0,
  discount_lines: [],
  term_price: null,
  person: { name: id.toUpperCase() },
  offering: { name: 'Ballet', price_minor: 32000, currency: 'ILS' },
  billing_schedule: schedule,
});
const load = (engagements: Record<string, unknown>[]) =>
  loadOwedItems(makeGrowFakeService({ tables: { engagements, billing_schedules: [] } }).service, {
    tenantId: TENANT,
    currency: 'ILS',
    personId: null,
  });

describe('a failed monthly payment in Owed to you', () => {
  it('shows, dated when it first failed, through retries and suspension', async () => {
    const items = await load([
      enrolment('retrying', { id: 's1', attempt_count: 2, first_failed_at: '2026-12-01T05:00:00Z', next_billing_date: '2026-12-01' }),
      enrolment('suspended', { id: 's2', attempt_count: 3, first_failed_at: '2026-11-01T05:00:00Z', next_billing_date: '2026-11-01' }),
      enrolment('paid', { id: 's3', attempt_count: 0, first_failed_at: null, next_billing_date: '2027-01-01' }),
    ]);
    expect(items.map((i) => [i.key, i.kind, i.since])).toEqual([
      ['monthly:retrying', 'monthly_failed', '2026-12-01T05:00:00Z'],
      ['monthly:suspended', 'monthly_failed', '2026-11-01T05:00:00Z'],
    ]);
    expect(items.every((i) => i.amountMinor === 32000)).toBe(true);
  });

  it('an older failure with no stored first date shows no date, never a guessed one', async () => {
    const items = await load([
      enrolment('old', { id: 's1', attempt_count: 2, first_failed_at: null, next_billing_date: '2026-12-01' }),
    ]);
    expect(items.map((i) => i.since)).toEqual(['']);
    const [client] = groupOwedByClient(items);
    expect(client.since).toBe('');
  });

  it("an unknown date never hides the client's oldest known date", () => {
    const base = { personId: 'a', personName: 'A', currency: 'ILS', amountMinor: 100 };
    const [client] = groupOwedByClient([
      { ...base, key: 'k1', since: '' },
      { ...base, key: 'k2', since: '2026-12-03' },
    ] as never);
    expect(client.since).toBe('2026-12-03');
  });
});
