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

const { dunning, chargeWithToken } = vi.hoisted(() => ({
  dunning: vi.fn(async () => ({ attemptCount: 1, nextAttemptAt: null, suspended: false })),
  chargeWithToken: vi.fn(async (_: { amountMinor: number }) => ({ providerPaymentRef: 'x' })),
}));
vi.mock('../../../../supabase/functions/_shared/payments/apply-billing-schedule-dunning-failure.ts', () => ({
  applyBillingScheduleDunningFailure: dunning,
}));
vi.mock('../../../../supabase/functions/_shared/payments/index.ts', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  getPaymentProviderForTenant: vi.fn(async () => ({ slug: 'takbull', chargeWithToken })),
}));

import { runBillingSchedule } from '../../../../supabase/functions/_shared/payments/renewal-billing.ts';
import { resolveMonthAmount } from '../../../../supabase/functions/_shared/payments/month-amount.ts';
import { getTakbullCredentials } from '../../../../supabase/functions/_shared/payments/takbull/credentials.ts';
import { ReadFailedError, isReadFailure, mustRead } from '../../../../supabase/functions/_shared/edge-runtime/must-read.ts';

const TENANT = 't-1';
const PLAN = { id: 'plan-1', tenant_id: TENANT, engagement_id: 'eng-1', billing_account_id: 'ba-1', attempt_count: 0 };
const CLASS_PRICE = 35000;
const DISCOUNT = 5000;

const studio = (extra: Record<string, Array<Record<string, unknown>>> = {}) =>
  makeFakeSupabase({
    tenants: [{ id: TENANT, currency: 'ILS', payment_provider: 'takbull', takes_cards: true }],
    engagements: [{ id: 'eng-1', person_id: 'p-1', offering_id: 'off-1', billing_account_id: 'ba-1', provider_customer_ref: null, discount_minor: DISCOUNT, first_discount_minor: 0, discount_lines: [] }],
    offerings: [{ id: 'off-1', name: 'Ballet', price_minor: CLASS_PRICE, currency: 'ILS', billing_mode: 'recurring' }],
    billing_schedules: [{ ...PLAN, next_billing_date: '2026-12-01', next_attempt_at: null, last_error: null, status: 'active', amount_minor: null, amount_note: null }],
    billing_month_adjustments: [],
    payments: [{ id: 'pay-0', engagement_id: 'eng-1', charge_type: 'initial', status: 'succeeded', provider: 'takbull', created_at: '2026-11-01' }],
    payment_method_tokens: [{ id: 'tok-1', billing_account_id: 'ba-1', provider: 'takbull', provider_token: 'tok', revoked_at: null, is_default: true }],
    ...extra,
  });

/** The same client, whose n-th read (1, 2, …) fails the way supabase-js says so. */
function failing(client: object, n: number) {
  const seen: string[] = [];
  const failed = { data: null, error: { message: 'canceling statement due to statement timeout', code: '57014' } };
  const wrap = (builder: object, table: string, writes = false): object =>
    new Proxy(builder, {
      get(target, key) {
        const value = Reflect.get(target, key) as unknown;
        if (typeof value !== 'function') return value;
        if (key === 'then' || key === 'single' || key === 'maybeSingle') {
          return (...args: unknown[]) => {
            const mine = !writes && seen.push(table) === n;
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
    const atStudio = { payment_method_tokens: [], payments: [{ id: 'pay-0', engagement_id: 'eng-1', charge_type: 'initial', status: 'succeeded', provider: 'manual', created_at: '2026-11-01' }] };
    const all = failing(studio(atStudio).client, 0);
    expect(await run(all.client)).toEqual({ outcome: 'skipped' });
    const n = all.seen.indexOf('payments') + 1;
    expect(n).toBeGreaterThan(0);
    expect(await run(failing(studio(atStudio).client, n).client)).toMatchObject({ outcome: 'not_tried' });
    expect(dunning).not.toHaveBeenCalled();
  });

  it('a card account that can’t be read is not a failed payment; a refused card still is', async () => {
    chargeWithToken.mockRejectedValueOnce(new Error('Takbull credentials not configured', { cause: new ReadFailedError('the studio’s keys', 'timeout') }));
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

describe('reads that decide money', () => {
  it('the month’s amount is never guessed', async () => {
    for (const n of [1, 2, 3]) {
      const { client } = failing(studio().client, n);
      await expect(resolveMonthAmount(client as never, { scheduleId: PLAN.id, period: '2026-12', classPriceMinor: CLASS_PRICE })).rejects.toBeInstanceOf(ReadFailedError);
    }
  });

  it('keys that can’t be read are told from keys that aren’t there, and checkout sees the same message', async () => {
    const answer = (value: unknown) => ({ rpc: async () => value }) as never;
    const unread = await getTakbullCredentials(answer({ data: null, error: { message: 'timeout' } }), TENANT).catch((e: Error) => e);
    const none = await getTakbullCredentials(answer({ data: [], error: null }), TENANT).catch((e: Error) => e);
    expect([isReadFailure(unread), isReadFailure(none)]).toEqual([true, false]);
    expect((unread as Error).message).toBe((none as Error).message);
  });

  it('no row is an answer, not a failure', () => {
    expect(mustRead({ data: null, error: { code: 'PGRST116', message: 'no rows' } }, 'x')).toBeNull();
    expect(mustRead({ data: null }, 'x')).toBeNull();
  });
});
