/**
 * Grow's saved-card charge with no clear answer is never tried again (1 Jan 2027, prevention
 * after the refund fixes). It had no time limit, and a lost answer marked the payment failed, so
 * the next renewal run could send the same charge again. Now no clear answer (no answer in time,
 * a lost connection, a gateway error, an answer we can't read) keeps it waiting for Grow's notice.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { chargeGrowSavedCard, GrowChargeUnclearError, noteGrowChargeUnclear } from '../../../../supabase/functions/_shared/payments/grow/token-charge';
import { AlreadyChargedError } from '../../../../supabase/functions/_shared/payments/already-charged';

const creds = { pageCode: 'p', userId: 'u', apiKey: 'k', invoiceLicenseNumber: null };
const params = {
  amountMinor: 4900,
  currency: 'ILS',
  idempotencyKey: 'renewal-1',
  metadata: { tenant_id: 't1', engagement_id: 'e1' },
  lineItem: { name: 'Monthly' },
  savedToken: 'tok',
} as never;
const answer = (fn: () => Promise<Response>) => vi.stubGlobal('fetch', vi.fn(fn));

afterEach(() => vi.unstubAllGlobals());

describe('a saved-card charge on Grow', () => {
  it('the normal way: a clear yes waits for the notice', async () => {
    answer(async () => new Response(JSON.stringify({ status: 1 }), { status: 200 }));
    await expect(chargeGrowSavedCard('https://grow.test', creds, params)).resolves.toMatchObject({ pendingWebhook: true });
    expect((fetch as unknown as { mock: { calls: Array<[string, RequestInit]> } }).mock.calls[0][1].signal).toBeInstanceOf(AbortSignal);
  });

  it('a clear no is a failed payment (it may be tried again)', async () => {
    answer(async () => new Response(JSON.stringify({ status: 0, err: { message: 'Card declined' } }), { status: 200 }));
    const err = await chargeGrowSavedCard('https://grow.test', creds, params).catch((e) => e);
    expect(err).not.toBeInstanceOf(AlreadyChargedError);
    expect(err.message).toBe('Card declined');
  });

  for (const [what, fn] of [
    ['no answer in time', async () => { throw new DOMException('timed out', 'TimeoutError'); }],
    ['a lost connection', async () => { throw new TypeError('connection reset'); }],
    ['a gateway error', async () => new Response('bad gateway', { status: 502 })],
    ['an answer we can\'t read', async () => new Response('<html>', { status: 200 })],
  ] as const) {
    it(`${what}: never tried again, it waits for Grow's notice`, async () => {
      answer(fn as () => Promise<Response>);
      await expect(chargeGrowSavedCard('https://grow.test', creds, params)).rejects.toBeInstanceOf(AlreadyChargedError);
    });
  }
});

describe('GrowPaymentProvider.createCharge', () => {
  it('a saved-card charge still waiting is never sent again, and one with no clear answer is never marked failed', async () => {
    const { readFileSync } = await import('node:fs');
    const { resolve } = await import('node:path');
    const src = readFileSync(resolve(__dirname, '../../../../supabase/functions/_shared/payments/providers/grow.ts'), 'utf8');
    const refuse = src.indexOf('if (params.savedToken && alreadyWaiting)');
    expect(refuse).toBeGreaterThan(-1);
    expect(refuse).toBeLessThan(src.indexOf('return await this.chargeWithSavedToken('));
    expect(src).toMatch(/if \(err instanceof AlreadyChargedError\) throw err;\s*(\/\/[^\n]*\n\s*)*if \(params\.savedToken \|\| !alreadyWaiting\) await markPendingGrowPaymentFailed/);
  });
});

describe('an unclear charge is written down', () => {
  it('as payment.charge_unclear, the same note Takbull writes, so the studio can be told', async () => {
    const rows: Array<Record<string, unknown>> = [];
    const service = { from: () => ({ insert: async (r: Record<string, unknown>) => (rows.push(r), { error: null }) }) } as never;
    answer(async () => { throw new DOMException('timed out', 'TimeoutError'); });
    const err = await chargeGrowSavedCard('https://grow.test', creds, params).catch((e) => e);
    expect(err).toBeInstanceOf(GrowChargeUnclearError);
    await noteGrowChargeUnclear(service, 't1', 'pay1', err);
    expect(rows).toEqual([expect.objectContaining({ tenant_id: 't1', action: 'payment.charge_unclear', entity_id: 'pay1' })]);
  });

  it('createCharge writes it before the payment is left waiting', async () => {
    const { readFileSync } = await import('node:fs');
    const { resolve } = await import('node:path');
    const src = readFileSync(resolve(__dirname, '../../../../supabase/functions/_shared/payments/providers/grow.ts'), 'utf8');
    expect(src).toMatch(/if \(err instanceof GrowChargeUnclearError\) await noteGrowChargeUnclear\(/);
  });
});
