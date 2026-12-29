/**
 * What clients owe opens fast (29 Dec 2026): working it out asked the database one thing after
 * another, up to 14 times in a row for a class priced by the term, so it took about a second before a client's
 * page and Finance showed what is owed. The reads are now asked for together.
 * These hold the number of waits down, and the amounts to what they were.
 * Run: pnpm -C apps/web test owed-few-waits.test.ts
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { countDatabaseWaits } from './helpers/databaseWaits';
import { makeGrowFakeService } from './helpers/growFakeService';
import { loadOwedItems } from '../../../../supabase/functions/_shared/owed/load-owed.ts';
import { loadEnrolmentFirstPayment } from '../../../../supabase/functions/_shared/payments/enrolment-first-payment.ts';
import { claimedUserId } from '../../../../supabase/functions/_shared/edge-runtime/tokenClaim.ts';

const TENANT = 'tenant-1';
const termClass = {
  id: 'ballet',
  tenant_id: TENANT,
  name: 'Ballet Tuesday',
  price_minor: 32000,
  currency: 'ILS',
  price_per_class_minor: 6000,
  early_price_per_class_minor: null,
  min_price_per_class_minor: null,
  day_of_week: 2,
  season_id: 'winter',
};
const enrolment = (id: string, person_id: string, over: Record<string, unknown> = {}) => ({
  id,
  tenant_id: TENANT,
  person_id,
  offering_id: 'ballet',
  season_id: 'winter',
  status: 'pending_payment',
  billing_status: null,
  created_at: `2026-12-1${id.slice(-1)}T08:00:00Z`,
  updated_at: null,
  discount_minor: 0,
  first_discount_minor: 0,
  discount_lines: [],
  term_price: null,
  own_monthly_minor: null,
  own_upfront_minor: null,
  person: { name: person_id },
  offering: termClass,
  billing_schedule: null,
  ...over,
});

/** Two sisters waiting to pay for a term-priced class (one already paid a trial), and a failed month. */
const tables = () => ({
  engagements: [
    enrolment('e1', 'sister-1'),
    enrolment('e2', 'sister-2'),
    enrolment('e3', 'other', {
      status: 'active',
      discount_minor: 2000,
      discount_lines: [{ kind: 'coupon', amount_minor: 2000 }],
      billing_schedule: { id: 's3', attempt_count: 1, first_failed_at: '2026-12-01T05:00:00Z', next_billing_date: '2026-12-01' },
    }),
  ],
  offerings: [termClass],
  seasons: [{ id: 'winter', start_date: '2027-01-05', end_date: '2027-03-16' }],
  tenants: [{ id: TENANT, class_reminders: {} }],
  tenant_term_pricing: [
    { tenant_id: TENANT, upfront_discount_pct: 5, round_minor: 500, early_enrol_by: null, early_until: null, sibling_discount_pct: 10, sibling_from: 2, trial_offering_id: 'trial' },
  ],
  people: [
    { id: 'sister-1', account_id: 'family' },
    { id: 'sister-2', account_id: 'family' },
  ],
  accounts: [{ id: 'family', early_price_until: null }],
  account_members: [
    { account_id: 'family', person_id: 'sister-1', role: 'member' },
    { account_id: 'family', person_id: 'sister-2', role: 'member' },
  ],
  payments: [
    { id: 'pay-1', tenant_id: TENANT, person_id: 'sister-1', offering_id: 'trial', status: 'succeeded', total_amount_minor: 4000, paid_at: '2026-12-09T08:00:00Z' },
  ],
  billing_schedules: [{ id: 's3', engagement_id: 'e3', amount_minor: null, amount_note: null }],
});

const load = async () => {
  const counted = countDatabaseWaits(makeGrowFakeService({ tables: tables() }).service as { from: (t: string) => object });
  const items = await loadOwedItems(counted.service as never, { tenantId: TENANT, currency: 'ILS', personId: null });
  return { items, waits: counted.waits() };
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-29T09:00:00Z') });
});
afterEach(() => {
  vi.useRealTimers();
});

describe('what clients owe is worked out in few waits', () => {
  it('waits for the database at most 5 times in a row, however many clients owe', async () => {
    expect((await load()).waits).toBeLessThanOrEqual(5);
  });

  it('gives the same amounts as before: term price, sister discount, paid trial, failed month', async () => {
    const { items } = await load();
    expect(Object.fromEntries(items.map((i) => [i.key, i.amountMinor]))).toEqual({
      'first:e1': 18000,
      'first:e2': 20000,
      'monthly:e3': 30000,
    });
  });

  it('is what the payment email asks for too, which reads the enrolment itself', async () => {
    const { items } = await load();
    const { service } = makeGrowFakeService({ tables: tables() });
    for (const id of ['e1', 'e2']) {
      expect((await loadEnrolmentFirstPayment(service, id, termClass.price_minor)).amountMinor).toBe(
        items.find((i) => i.key === `first:${id}`)?.amountMinor,
      );
    }
  });
});

describe('whose profile may be fetched ahead of the sign-in check', () => {
  const token = (payload: unknown) => `Bearer h.${btoa(JSON.stringify(payload)).replace(/=+$/, '')}.s`;
  const ask = (authorization?: string) =>
    claimedUserId(new Request('https://studio.example', { headers: authorization ? { Authorization: authorization } : {} }));

  it('reads the id a token names, and nothing from anything else', () => {
    const id = '11111111-1111-4111-8111-111111111111';
    expect(ask(token({ sub: id }))).toBe(id);
    expect(ask(token({ role: 'anon' }))).toBeNull();
    expect(ask(token({ sub: 'x,role.eq.admin' }))).toBeNull();
    expect(ask('Bearer sb_publishable_key')).toBeNull();
    expect(ask('Bearer a.%%%.c')).toBeNull();
    expect(ask()).toBeNull();
  });
});
