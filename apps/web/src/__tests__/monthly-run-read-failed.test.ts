/**
 * Bug (found 29 Dec 2026, reading the code): the nightly run took a failed database read for "there
 * is none". A discount or own price it couldn't read became the full class price, and a card it
 * couldn't read became "your payment didn't go through" to the family and a counted attempt.
 * Now a plan whose details can't be read stays exactly as it was, is reported, and is tried on the
 * next run. Every read of a run is made to fail in turn, so one added later is covered too.
 * Fakes only; no provider or database calls. Run: pnpm -C apps/web test monthly-run-read-failed
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { makeFakeSupabase } from '../test/fakeSupabase';

const { dunning, chargeWithToken, real } = vi.hoisted(() => ({
  real: { provider: null as unknown },
  dunning: vi.fn(async () => ({ attemptCount: 1, nextAttemptAt: null, suspended: false })),
  chargeWithToken: vi.fn(async (_: { amountMinor: number }) => ({ providerPaymentRef: 'x' })),
}));
vi.mock('../../../../supabase/functions/_shared/payments/apply-billing-schedule-dunning-failure.ts', () => ({
  applyBillingScheduleDunningFailure: dunning,
}));
vi.mock('../../../../supabase/functions/_shared/payments/index.ts', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  getPaymentProviderForTenant: vi.fn(async () => real.provider ?? { slug: 'takbull', chargeWithToken }),
}));

import { runBillingSchedule } from '../../../../supabase/functions/_shared/payments/renewal-billing.ts';
import { resolveMonthAmount } from '../../../../supabase/functions/_shared/payments/month-amount.ts';
import { TakbullPaymentProvider } from '../../../../supabase/functions/_shared/payments/providers/takbull.ts';
import { MockTakbullApi } from '../../../../supabase/functions/_shared/payments/takbull/mock.ts';
import { makeMonthlyPlan, retryMonthlyPlans } from '../../../../supabase/functions/_shared/payments/monthly-plan.ts';
import { insertPendingGrowPayment } from '../../../../supabase/functions/_shared/payments/grow/pending-charge.ts';
import { activateInitialEngagement } from '../../../../supabase/functions/_shared/payments/finalise-payment.ts';
import { loadTermPrice, saveTermPlan } from '../../../../supabase/functions/_shared/payments/term-price.ts';
import { getTakbullCredentials } from '../../../../supabase/functions/_shared/payments/takbull/credentials.ts';
import { DatabaseFailedError, isDatabaseFailure, mustRead } from '../../../../supabase/functions/_shared/edge-runtime/must-read.ts';

const TENANT = 't-1';
// A real id, as in the database: a Takbull charge key names its month only after one (renewal-<uuid>-YYYY-MM).
const ENG = '0b7c4a52-3d1e-4f6a-9b8c-2e5d7f1a3c90';
const PLAN = { id: 'plan-1', tenant_id: TENANT, engagement_id: ENG, billing_account_id: 'ba-1', attempt_count: 0 };
const CLASS_PRICE = 35000;
const DISCOUNT = 5000;

const studio = (extra: Record<string, Array<Record<string, unknown>>> = {}) =>
  makeFakeSupabase({
    tenants: [{ id: TENANT, currency: 'ILS', payment_provider: 'takbull', takes_cards: true }],
    engagements: [{ id: ENG, person_id: 'p-1', offering_id: 'off-1', billing_account_id: 'ba-1', provider_customer_ref: null, discount_minor: DISCOUNT, first_discount_minor: 0, discount_lines: [] }],
    offerings: [{ id: 'off-1', name: 'Ballet', price_minor: CLASS_PRICE, currency: 'ILS', billing_mode: 'recurring' }],
    billing_schedules: [{ ...PLAN, next_billing_date: '2026-12-01', next_attempt_at: null, last_error: null, status: 'active', amount_minor: null, amount_note: null }],
    billing_month_adjustments: [],
    payments: [{ id: 'pay-0', engagement_id: ENG, charge_type: 'initial', status: 'succeeded', provider: 'takbull', created_at: '2026-11-01' }],
    payment_method_tokens: [{ id: 'tok-1', billing_account_id: 'ba-1', provider: 'takbull', provider_token: 'tok', revoked_at: null, is_default: true }],
    ...extra,
  });

/** The same client, whose n-th read (or save) fails the way supabase-js says so. */
function failing(client: object, n: number, kind: 'read' | 'save' = 'read') {
  const seen: string[] = [];
  const failed = { data: null, error: { message: 'canceling statement due to statement timeout', code: '57014' } };
  const wrap = (builder: object, table: string, writes = false): object =>
    new Proxy(builder, {
      get(target, key) {
        const value = Reflect.get(target, key) as unknown;
        if (typeof value !== 'function') return value;
        if (key === 'then' || key === 'single' || key === 'maybeSingle') {
          return (...args: unknown[]) => {
            const mine = writes === (kind === 'save') && seen.push(table) === n;
            if (mine && key === 'then') return Promise.resolve(failed).then(...(args as [never]));
            return mine ? Promise.resolve(failed) : value.apply(target, args);
          };
        }
        return (...args: unknown[]) =>
          wrap(value.apply(target, args) as object, table, writes || ['insert', 'update', 'upsert', 'delete'].includes(String(key)));
      },
    });
  return {
    seen,
    client: new Proxy(client, {
      get: (target, key) =>
        key === 'from'
          ? (table: string) => wrap((target as { from: (t: string) => object }).from(table), table)
          : Reflect.get(target, key),
    }),
  };
}

const report = vi.fn(async (_: unknown) => null);
const run = (client: unknown) => runBillingSchedule(client as never, PLAN, '2026-12', report);

beforeEach(() => {
  real.provider = null;
  dunning.mockClear();
  chargeWithToken.mockClear();
  report.mockClear();
});

describe('the nightly run when the database can’t be read', () => {
  it('normally charges the class price less the discount', async () => {
    const { client } = studio();
    expect(await run(client)).toEqual({ outcome: 'charged' });
    expect(chargeWithToken).toHaveBeenCalledWith(expect.objectContaining({ amountMinor: CLASS_PRICE - DISCOUNT }));
  });

  it('whichever read fails: no charge, no counted attempt, no message, the plan as it was, and we are told', async () => {
    const all = failing(studio().client, 0);
    await run(all.client);
    expect(new Set(all.seen)).toEqual(new Set(['engagements', 'offerings', 'tenants', 'billing_schedules', 'payment_method_tokens', 'billing_month_adjustments', ...(all.seen.includes('payments') ? ['payments'] : [])]));

    for (let n = 1; n <= all.seen.length; n += 1) {
      chargeWithToken.mockClear();
      report.mockClear();
      const { db, client } = studio();
      const before = structuredClone(db.tables);
      const what = `read ${n} (${all.seen[n - 1]})`;
      expect(await run(failing(client, n).client), what).toMatchObject({ outcome: 'not_tried', error: expect.stringContaining('Could not read') });
      expect(chargeWithToken, what).not.toHaveBeenCalled();
      expect(dunning, what).not.toHaveBeenCalled();
      expect(report, what).toHaveBeenCalledOnce();
      expect(db.tables, what).toEqual(before);
    }
  });

  it('a family who pays at the studio gets no "payment failed" when the first payment can’t be read', async () => {
    const atStudio = { payment_method_tokens: [], payments: [{ id: 'pay-0', engagement_id: ENG, charge_type: 'initial', status: 'succeeded', provider: 'manual', created_at: '2026-11-01' }] };
    const all = failing(studio(atStudio).client, 0);
    expect(await run(all.client)).toEqual({ outcome: 'skipped' });
    const n = all.seen.indexOf('payments') + 1;
    expect(n).toBeGreaterThan(0);
    expect(await run(failing(studio(atStudio).client, n).client)).toMatchObject({ outcome: 'not_tried' });
    expect(dunning).not.toHaveBeenCalled();
  });

  it('cards switched off because the studio’s own plan ended: whichever read fails, no family is charged or told a payment failed', async () => {
    const ended = { tenants: [{ id: TENANT, currency: 'ILS', payment_provider: 'takbull', takes_cards: false, card_account_unpaid_since: '2026-11-20' }] };
    const all = failing(studio(ended).client, 0);
    expect(await run(all.client)).toEqual({ outcome: 'skipped' });
    for (let n = 1; n <= all.seen.length; n += 1) {
      const { outcome } = await run(failing(studio(ended).client, n).client);
      expect(['skipped', 'not_tried'], `read ${n} (${all.seen[n - 1]})`).toContain(outcome);
    }
    expect(chargeWithToken).not.toHaveBeenCalled();
    expect(dunning).not.toHaveBeenCalled();
  });

  it('a card account that can’t be read is not a failed payment; a refused card still is', async () => {
    chargeWithToken.mockRejectedValueOnce(new Error('Takbull credentials not configured', { cause: new DatabaseFailedError('the studio’s keys', 'timeout') }));
    expect(await run(studio().client)).toMatchObject({ outcome: 'not_tried' });
    expect(dunning).not.toHaveBeenCalled();

    chargeWithToken.mockRejectedValueOnce(new Error('Card declined'));
    expect(await run(studio().client)).toMatchObject({ outcome: 'failed' });
    expect(dunning).toHaveBeenCalledOnce();
  });

  it('no saved card is still a failed payment', async () => {
    expect(await run(studio({ payment_method_tokens: [] }).client)).toMatchObject({ outcome: 'failed' });
    expect(dunning).toHaveBeenCalledOnce();
  });
});

describe('with the real Takbull code and a pretend Takbull', () => {
  const people = {
    people: [{ id: 'p-1', account_id: null, name: 'A', email: 'a@example.test' }],
    billing_accounts: [{ id: 'ba-1', person_id: 'p-1', account_id: null, business_tax_id: null }],
    takbull_orders: [], audit_log: [], document_queue: [],
  };
  const night = (client: unknown, api: MockTakbullApi) => {
    real.provider = new TakbullPaymentProvider(client as never, async () => api);
    return run(client);
  };
  beforeEach(() => {
    vi.stubEnv('SUPABASE_URL', 'https://proj.supabase.co');
    vi.stubEnv('APP_URL', 'https://studio.test');
  });

  it('charges once and moves the plan on', async () => {
    const { db, client } = studio(people);
    const api = new MockTakbullApi();
    expect(await night(client, api)).toEqual({ outcome: 'charged' });
    expect(api.tokenCharges).toHaveLength(1);
    expect(db.tables.billing_schedules[0]).toMatchObject({ next_billing_date: '2027-01-01', attempt_count: 0 });
  });

  for (const kind of ['read', 'save'] as const) {
    it(`whichever ${kind} fails, on any night: never a second charge, never "it failed", and the plan ends up moved on`, async () => {
      const all = failing(studio(people).client, 0, kind);
      await night(all.client, new MockTakbullApi());
      expect(all.seen.length).toBeGreaterThan(3);
      for (let n = 1; n <= all.seen.length; n += 1) {
        const what = `${kind} ${n} (${all.seen[n - 1]})`;
        dunning.mockClear();
        const { db, client } = studio(people);
        const api = new MockTakbullApi();
        await night(failing(client, n, kind).client, api);
        await night(client, api);
        await night(client, api);
        expect(dunning, what).not.toHaveBeenCalled();
        expect(api.tokenCharges.length, what).toBeLessThanOrEqual(1);
        const paid = db.tables.payments.filter((p) => p.charge_type === 'renewal');
        const moved = db.tables.billing_schedules[0].next_billing_date === '2027-01-01';
        // Charged, but the payment couldn't be marked paid: it waits for Takbull's notice, and it is written down.
        const waiting = paid.some((p) => p.status === 'pending') && db.tables.audit_log.some((a) => a.action === 'payment.charge_unclear');
        expect(moved || waiting, what).toBe(true);
      }
    });
  }

  it.each([
    ['by card link', { provider: 'takbull', provider_payment_ref: 'tx-1' }, [{ payment_id: 'pay-1', tenant_id: TENANT, charge_key: 'cardlink_1', paid_for_period: '2026-12' }]],
    ['by hand', { provider: 'manual', provider_payment_ref: 'manual_renewal_plan-1_2026-12' }, []],
  ])('a month paid %s, whose plan never moved on, is finished and not charged', async (_how, payment, orders) => {
    const { db, client } = studio({
      ...people,
      payments: [{ id: 'pay-1', engagement_id: ENG, charge_type: 'renewal', status: 'succeeded', created_at: '2026-12-01', ...payment }],
      takbull_orders: orders,
    });
    const api = new MockTakbullApi();
    expect(await night(client, api)).toEqual({ outcome: 'skipped' });
    expect(api.tokenCharges).toHaveLength(0);
    expect(dunning).not.toHaveBeenCalled();
    expect(db.tables.billing_schedules[0]).toMatchObject({ next_billing_date: '2027-01-01', attempt_count: 0 });
  });

  it('a month left open after a failed try is never replaced by the next month’s charge', async () => {
    const { db, client } = studio(people);
    const api = new MockTakbullApi();
    real.provider = new TakbullPaymentProvider(client as never, async () => api);
    for (const month of ['2027-01', '2027-02']) {
      expect(await runBillingSchedule(client as never, { ...PLAN, attempt_count: 1 }, month, report)).toEqual({ outcome: 'skipped' });
    }
    expect(api.tokenCharges).toHaveLength(0);
    expect(String(db.tables.billing_schedules[0].next_billing_date)).toMatch(/^2026-12/);
  });

  it('a month already paid under an earlier attempt is finished, not charged again', async () => {
    const { db, client } = studio({
      ...people,
      payments: [{ id: 'pay-1', engagement_id: ENG, charge_type: 'renewal', status: 'succeeded', provider: 'takbull', created_at: '2026-12-01' }],
      takbull_orders: [{ payment_id: 'pay-1', tenant_id: TENANT, charge_key: `renewal-${ENG}-2026-12-a0`, paid_for_period: '2026-12' }],
      billing_schedules: [{ ...PLAN, attempt_count: 1, next_billing_date: '2026-12-01', next_attempt_at: null, last_error: null, status: 'active', amount_minor: null, amount_note: null }],
    });
    const api = new MockTakbullApi();
    real.provider = new TakbullPaymentProvider(client as never, async () => api);
    expect(await runBillingSchedule(client as never, { ...PLAN, attempt_count: 1 }, '2026-12', report)).toEqual({ outcome: 'skipped' });
    expect(api.tokenCharges).toHaveLength(0);
    expect(db.tables.billing_schedules[0]).toMatchObject({ next_billing_date: '2027-01-01', attempt_count: 0 });
  });
});

describe('the plan made after a first payment', () => {
  const paid = () => studio({ billing_schedules: [], audit_log: [] });
  const params = { tenantId: TENANT, engagementId: ENG };
  const day = new Date('2026-12-10T10:00:00Z');

  it('one failure is tried again at once', async () => {
    const { db, client } = paid();
    await makeMonthlyPlan(failing(client, 1).client as never, params, day);
    expect(db.tables.billing_schedules).toHaveLength(1);
    expect(db.tables.audit_log).toHaveLength(0);
  });

  it('still failing: never throws, is written down, and the nightly run makes it once, dated from the payment', async () => {
    const { db, client } = paid();
    const down = { from: (t: string) => (t === 'audit_log' ? client.from(t) : (failing(client, 1).client as typeof client).from(t)) };
    await expect(makeMonthlyPlan(down as never, params, day)).resolves.toBeUndefined();
    expect(db.tables.billing_schedules).toHaveLength(0);
    expect(db.tables.audit_log[0]).toMatchObject({ action: 'monthly_plan_not_made', entity_id: ENG });

    db.tables.audit_log[0].created_at = day.toISOString();
    await retryMonthlyPlans(client as never, new Date('2027-01-02T01:00:00Z'));
    await retryMonthlyPlans(client as never, new Date('2027-01-03T01:00:00Z'));
    expect(db.tables.billing_schedules).toHaveLength(1);
    expect(db.tables.billing_schedules[0].next_billing_date).toBe('2027-01-01');
  });

  it('someone who left before the nightly run gets no plan', async () => {
    const { db, client } = paid();
    db.tables.engagements[0].status = 'cancelled';
    db.tables.audit_log.push({ id: 'a-1', tenant_id: TENANT, action: 'monthly_plan_not_made', entity_id: ENG, created_at: day.toISOString() });
    await retryMonthlyPlans(client as never, new Date('2026-12-11T01:00:00Z'));
    expect(db.tables.billing_schedules).toHaveLength(0);
  });

  it('paid just after midnight on the 1st: that month is paid, the next one is due', async () => {
    const { db, client } = paid();
    await makeMonthlyPlan(client as never, params, new Date('2026-12-31T22:30:00Z')); // 00:30 on 1 January in Israel
    expect(db.tables.billing_schedules[0].next_billing_date).toBe('2027-02-01');
  });

  it('paid before the classes start: it pays their first month, so the plan starts the month after', async () => {
    const starts = async (start_date: string) => {
      const { db, client } = paid();
      db.tables.engagements[0].season = { start_date };
      await makeMonthlyPlan(client as never, params, day);
      return db.tables.billing_schedules[0].next_billing_date;
    };
    expect(await starts('2027-01-05')).toBe('2027-02-01');
    expect(await starts('2027-03-01')).toBe('2027-04-01');
    // Joined while the classes run: the month after the one they paid in, as before.
    expect(await starts('2026-12-16')).toBe('2027-01-01');
    expect(await starts('2026-10-01')).toBe('2027-01-01');
  });
});

describe('a paid family', () => {
  it('is never left without a place because we couldn’t look', async () => {
    const { client } = studio({ engagements: [{ id: ENG, tenant_id: TENANT, status: 'active', offering_id: 'off-1' }], audit_log: [] });
    expect(await activateInitialEngagement(failing(client, 1).client as never, TENANT, ENG)).toMatchObject({ status: 'active', skipped: false });
    const down = { from: () => (failing(client, 1).client as typeof client).from('engagements') };
    await expect(activateInitialEngagement(down as never, TENANT, ENG)).rejects.toBeInstanceOf(DatabaseFailedError);
  });
});

describe('reads that decide money', () => {
  it('no payment starts when the price shown couldn’t be saved', async () => {
    const { client } = studio();
    const loaded = { price: {}, trialPaymentId: null };
    await expect(saveTermPlan(failing(client, 1, 'save').client as never, ENG, loaded as never, 'monthly')).rejects.toBeInstanceOf(DatabaseFailedError);
  });

  it('a Grow month already paid is not a failed payment', async () => {
    const { client } = studio({
      payments: [{ id: 'pay-1', provider: 'grow', tenant_id: TENANT, engagement_id: ENG, total_amount_minor: 100, status: 'succeeded', provider_payment_ref: 'ref-1' }],
    });
    chargeWithToken.mockImplementationOnce(async () => {
      await insertPendingGrowPayment(client as never, {
        transactionUniqueIdentifier: 'ref-1', amountMinor: 100, currency: 'ILS',
        metadata: { tenant_id: TENANT, engagement_id: ENG } as never,
      });
      return { providerPaymentRef: 'never' };
    });
    expect(await run(client)).toEqual({ outcome: 'skipped' });
    expect(dunning).not.toHaveBeenCalled();
  });


  it('a term price is never worked out with something missing', async () => {
    const term = () => studio({
      engagements: [{
        id: ENG, tenant_id: TENANT, person_id: 'p-1', offering_id: 'off-1', season_id: 's-1', created_at: '2026-12-01T10:00:00Z', status: 'pending_payment', term_price: null,
        offering: { price_per_class_minor: 5000, early_price_per_class_minor: null, min_price_per_class_minor: null, day_of_week: 3, season_id: 's-1' },
      }],
      seasons: [{ id: 's-1', start_date: '2026-12-01', end_date: '2027-03-31' }],
      tenant_term_pricing: [{ tenant_id: TENANT, upfront_discount_pct: 5, round_minor: 500, sibling_discount_pct: 10, sibling_from: 2, trial_offering_id: 'trial' }],
      people: [{ id: 'p-1', account_id: 'acc-1' }],
      accounts: [{ id: 'acc-1', early_price_until: null }],
      account_members: [{ account_id: 'acc-1', person_id: 'p-1', role: 'member' }],
      payments: [{ id: 'trial-1', tenant_id: TENANT, person_id: 'p-1', offering_id: 'trial', status: 'succeeded', total_amount_minor: 5000, paid_at: '2026-11-20' }],
    }).client;
    const now = new Date('2026-12-02T10:00:00Z');
    const all = failing(term(), 0);
    expect(await loadTermPrice(all.client as never, ENG, now)).toMatchObject({ trialPaymentId: 'trial-1' });
    expect(all.seen.length).toBeGreaterThanOrEqual(9);
    for (let n = 1; n <= all.seen.length; n += 1) {
      await expect(loadTermPrice(failing(term(), n).client as never, ENG, now), `read ${n} (${all.seen[n - 1]})`).rejects.toBeInstanceOf(DatabaseFailedError);
    }
  });

  it('the month’s amount is never guessed', async () => {
    for (const n of [1, 2, 3]) {
      const { client } = failing(studio().client, n);
      await expect(resolveMonthAmount(client as never, { scheduleId: PLAN.id, period: '2026-12', classPriceMinor: CLASS_PRICE })).rejects.toBeInstanceOf(DatabaseFailedError);
    }
  });

  it('keys that can’t be read are told from keys that aren’t there, and checkout sees the same message', async () => {
    const answer = (value: unknown) => ({ rpc: async () => value }) as never;
    const unread = await getTakbullCredentials(answer({ data: null, error: { message: 'timeout' } }), TENANT).catch((e: Error) => e);
    const none = await getTakbullCredentials(answer({ data: [], error: null }), TENANT).catch((e: Error) => e);
    expect([isDatabaseFailure(unread), isDatabaseFailure(none)]).toEqual([true, false]);
    expect((unread as Error).message).toBe((none as Error).message);
  });

  it('no row is an answer, not a failure', () => {
    expect(mustRead({ data: null, error: { code: 'PGRST116', message: 'no rows' } }, 'x')).toBeNull();
    expect(mustRead({ data: null }, 'x')).toBeNull();
  });
});
