/**
 * A refund's answer: a clear "no" or unclear (1 Jan 2027, after the late-payment double refund).
 *
 * Only a "no" that the provider's own docs confirm frees a refund's claim, so it may be asked
 * again. Anything else (no code, a code the docs don't explain, no answer in time) is unclear: the
 * claim stays and the studio checks. And one refund of a payment at a time, whoever started it.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeFakeSupabase } from '../test/fakeSupabase';
import { TakbullPaymentProvider } from '../../../../supabase/functions/_shared/payments/providers/takbull';
import { GrowPaymentProvider } from '../../../../supabase/functions/_shared/payments/providers/grow';
import { GROW_REFUND_TIMEOUT_MS } from '../../../../supabase/functions/_shared/payments/providers/refund-answers';
import { StripePaymentProvider } from '../../../../supabase/functions/_shared/payments/providers/stripe';
import { MockTakbullApi } from '../../../../supabase/functions/_shared/payments/takbull/mock';
import { TakbullApiError } from '../../../../supabase/functions/_shared/payments/takbull/client';
import { RefundNotMadeError } from '../../../../supabase/functions/_shared/payments/refund-errors';
import {
  claimRefundKey,
  settleRefundKey,
  STALE_REFUND_CLAIM_MS,
} from '../../../../supabase/functions/_shared/payments/record-request-key';

const TENANT = '00000000-0000-4000-8000-0000000000aa';
const TX = '000001003';

describe('Takbull', () => {
  function takbull(opts: { code?: number | null; status?: number; statusCode?: number; txFails?: boolean; refunded?: number; http?: number }) {
    const { client } = makeFakeSupabase({
      payments: [{ id: 'pay-1', tenant_id: TENANT, provider: 'takbull', provider_payment_ref: TX, status: 'succeeded',
        total_amount_minor: 35000, refund_amount_minor: opts.refunded ?? 0 }],
    });
    const api = new MockTakbullApi();
    api.refund = () => Promise.reject(new TakbullApiError('Takbull said something', {
      endpoint: 'api/ExtranalAPI/Refund',
      ...(opts.http ? { httpStatus: opts.http } : {}),
      ...(opts.code !== undefined ? { code: opts.code as number } : {}),
      retryable: false,
    }));
    api.getTransaction = () => opts.txFails
      ? Promise.reject(new Error('timed out'))
      : Promise.resolve({ amount: 350, statusCode: opts.statusCode ?? 0, status: opts.status ?? 1 });
    return new TakbullPaymentProvider(client as never, async () => api).refundCharge({ providerPaymentRef: TX, amountMinor: 35000 });
  }

  it('a refusal, and GetTransaction then says the payment is still approved and untouched: a clear no', async () => {
    await expect(takbull({ code: 5 })).rejects.toBeInstanceOf(RefundNotMadeError);
  });

  it('internalCode null (no code): unclear, never a no', async () => {
    await expect(takbull({ code: null })).rejects.not.toBeInstanceOf(RefundNotMadeError);
    await expect(takbull({})).rejects.not.toBeInstanceOf(RefundNotMadeError);
  });

  it('a refusal while GetTransaction says refunded, partly refunded, or gives no clear answer: unclear', async () => {
    for (const status of [3, 5, 4]) await expect(takbull({ code: 5, status })).rejects.not.toBeInstanceOf(RefundNotMadeError);
    await expect(takbull({ code: 5, statusCode: 1 })).rejects.not.toBeInstanceOf(RefundNotMadeError);
    await expect(takbull({ code: 5, txFails: true })).rejects.not.toBeInstanceOf(RefundNotMadeError);
  });

  it('a refusal after an earlier part refund: unclear (status 1 can no longer show nothing moved)', async () => {
    await expect(takbull({ code: 5, refunded: 1000 })).rejects.not.toBeInstanceOf(RefundNotMadeError);
  });

  it('an HTTP error or a timeout: unclear', async () => {
    await expect(takbull({ http: 500 })).rejects.not.toBeInstanceOf(RefundNotMadeError);
  });
});

describe('Grow', () => {
  function service() {
    return {
      rpc: async () => ({ data: [{ payment_provider_public_key: 'page', payment_provider_secret_key: 'key' }], error: null }),
      from: (table: string) => table === 'payments'
        ? { select: () => ({ eq: () => ({ maybeSingle: async () => ({
          data: { tenant_id: TENANT, provider_transaction_id: '9988776', provider_transaction_token: 'tok' }, error: null }) }) }) }
        : { select: () => ({ eq: () => ({ single: async () => ({ data: { payment_provider_account_id: 'u1' }, error: null }) }) }) },
    } as never;
  }
  const refund = () => new GrowPaymentProvider(service()).refundCharge!({ providerPaymentRef: 'grow_1', amountMinor: 35000 });
  const answer = (body: unknown, status = 200) => vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify(body), { status }));

  beforeEach(() => vi.stubEnv('GROW_API_BASE', 'https://grow.test/api/light/server/1.0'));
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });

  it("a refusal Grow's error list names (e.g. 130, no part refund on the day): a clear no, with Grow's words", async () => {
    answer({ status: 0, err: { id: 130, message: 'no partial refund today' } });
    const err = await refund().catch((e) => e);
    expect(err).toBeInstanceOf(RefundNotMadeError);
    expect(err.message).toMatch(/no partial refund today/);
  });

  it('a code that may still mean money moves (10, 107, 110 sent for approval, 210 already refunded), an unknown code or none: unclear', async () => {
    for (const err of [{ id: 10 }, { id: 107 }, { id: 110 }, { id: 210 }, { id: 999 }, null]) {
      answer({ status: 0, err });
      await expect(refund()).rejects.not.toBeInstanceOf(RefundNotMadeError);
      vi.restoreAllMocks();
    }
  });

  it('an HTTP error or an answer that cannot be read: unclear', async () => {
    answer({ status: 0, err: { id: 130 } }, 500);
    await expect(refund()).rejects.not.toBeInstanceOf(RefundNotMadeError);
    vi.restoreAllMocks();
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('<html>', { status: 200 }));
    await expect(refund()).rejects.not.toBeInstanceOf(RefundNotMadeError);
  });

  it('the call has a time limit, and running out of time is unclear, never a no', async () => {
    const spy = vi.spyOn(globalThis, 'fetch').mockImplementation(() => Promise.reject(new DOMException('timed out', 'TimeoutError')));
    await expect(refund()).rejects.not.toBeInstanceOf(RefundNotMadeError);
    const init = spy.mock.calls[0][1] as RequestInit;
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(GROW_REFUND_TIMEOUT_MS).toBeGreaterThan(0);
  });
});

describe('Stripe', () => {
  function stripe(err: { type: string; message?: string }) {
    const provider = new StripePaymentProvider({
      from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { tenant_id: TENANT }, error: null }) }) }) }),
    } as never);
    (provider as unknown as { getStripe: unknown }).getStripe = async () => ({
      stripe: { refunds: { create: () => Promise.reject(err) } },
    });
    return provider.refundCharge!({ providerPaymentRef: 'pi_1', amountMinor: 100 });
  }

  it('an invalid request (wrong parameters or state, per Stripe): a clear no', async () => {
    await expect(stripe({ type: 'StripeInvalidRequestError', message: 'already refunded' })).rejects.toBeInstanceOf(RefundNotMadeError);
  });

  it('a connection error, an API error or a card error: unclear', async () => {
    for (const type of ['StripeConnectionError', 'StripeAPIError', 'StripeCardError']) {
      await expect(stripe({ type })).rejects.not.toBeInstanceOf(RefundNotMadeError);
    }
  });
});

describe('one refund of a payment at a time', () => {
  /** refund_request_claims with its primary key and the one-working-per-payment index. */
  function claimsDb(rows: Array<Record<string, unknown>> = [], fail: { read?: boolean; settle?: boolean } = {}) {
    const from = () => {
      const filters: Array<(r: Record<string, unknown>) => boolean> = [];
      let patch: Record<string, unknown> | null = null;
      let del = false;
      const run = () => {
        if ((patch || del) && fail.settle) return { data: null, error: { message: 'down' } };
        if (!patch && !del && fail.read) return { data: null, error: { message: 'down' } };
        const found = rows.filter((r) => filters.every((f) => f(r)));
        if (patch) for (const r of found) Object.assign(r, patch);
        if (del) for (const r of found) rows.splice(rows.indexOf(r), 1);
        return { data: found.map((r) => ({ ...r })), error: null };
      };
      const q: Record<string, unknown> = {
        select: () => q,
        eq: (k: string, v: unknown) => (filters.push((r) => r[k] === v), q),
        lt: (k: string, v: string) => (filters.push((r) => String(r[k]) < v), q),
        update: (p: Record<string, unknown>) => ((patch = p), q),
        delete: () => ((del = true), q),
        insert: (row: Record<string, unknown>) => {
          if (rows.some((r) => r.tenant_id === row.tenant_id && r.request_key === row.request_key)) {
            return Promise.resolve({ error: { code: '23505', message: 'refund_request_claims_pkey' } });
          }
          if (rows.some((r) => r.original_payment_id === row.original_payment_id && r.state === 'working')) {
            return Promise.resolve({ error: { code: '23505', message: 'refund_request_claims_one_working_per_payment' } });
          }
          rows.push({ state: 'working', created_at: new Date().toISOString(), ...row });
          return Promise.resolve({ error: null });
        },
        maybeSingle: () => { const r = run(); return Promise.resolve({ data: r.data?.[0] ?? null, error: r.error }); },
        then: (ok: (v: unknown) => void, bad?: (e: unknown) => void) => Promise.resolve(run()).then(ok, bad),
      };
      return q;
    };
    return { db: { from } as never, rows };
  }
  const P = 'pay-1';

  it("the Refund window's own key, while OpalSwift gives the same payment back by itself: nothing is asked twice", async () => {
    const { db } = claimsDb();
    expect(await claimRefundKey(db, { tenantId: TENANT, key: P, originalPaymentId: P })).toEqual({ claimed: true });
    expect(await claimRefundKey(db, { tenantId: TENANT, key: 'window-key', originalPaymentId: P }))
      .toEqual({ claimed: false, state: 'busy', paymentId: null });
  });

  it('part refunds one after the other still work', async () => {
    const { db } = claimsDb();
    await claimRefundKey(db, { tenantId: TENANT, key: 'part-1', originalPaymentId: P });
    expect(await settleRefundKey(db, { tenantId: TENANT, key: 'part-1', outcome: 'done', paymentId: 'r1' })).toBe(true);
    expect(await claimRefundKey(db, { tenantId: TENANT, key: 'part-2', originalPaymentId: P })).toEqual({ claimed: true });
  });

  it('a claim left working by a run that stopped becomes unsure, then a new refund may start', async () => {
    const old = new Date(Date.now() - STALE_REFUND_CLAIM_MS - 60_000).toISOString();
    const { db, rows } = claimsDb([{ tenant_id: TENANT, request_key: P, original_payment_id: P, state: 'working', created_at: old }]);
    expect(await claimRefundKey(db, { tenantId: TENANT, key: 'window-key', originalPaymentId: P })).toEqual({ claimed: true });
    expect(rows.find((r) => r.request_key === P)!.state).toBe('unsure');
    // And the payment's own key is never asked again by itself.
    expect(await claimRefundKey(db, { tenantId: TENANT, key: P, originalPaymentId: P })).toMatchObject({ claimed: false });
  });

  it('not being able to read a claim is never "free to refund"', async () => {
    const { db } = claimsDb([{ tenant_id: TENANT, request_key: P, original_payment_id: P, state: 'done', created_at: new Date().toISOString() }], { read: true });
    await expect(claimRefundKey(db, { tenantId: TENANT, key: P, originalPaymentId: P })).rejects.toThrow(/refund claim failed/);
  });

  it("a failed save of the outcome is not ignored: it says so, and the claim stays, so it can't be refunded twice", async () => {
    const { db, rows } = claimsDb();
    await claimRefundKey(db, { tenantId: TENANT, key: P, originalPaymentId: P });
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { db: broken } = claimsDb(rows, { settle: true });
    expect(await settleRefundKey(broken, { tenantId: TENANT, key: P, outcome: 'free' })).toBe(false);
    expect(log).toHaveBeenCalled();
    expect(rows).toHaveLength(1);
    expect(await claimRefundKey(db, { tenantId: TENANT, key: P, originalPaymentId: P })).toMatchObject({ claimed: false });
    log.mockRestore();
  });
});
