/**
 * Follow-up to refund-twice.test.tsx (29 Dec 2026): process-refund called the payment provider
 * before it saved the refund row, so two presses at the same instant could both refund at the
 * provider before the unique key stopped the second row. The key is now claimed first
 * (refund_request_claims), before any money moves; an unclear answer is never tried again by
 * itself, and a clear "no" frees the key.
 * Run: pnpm -C apps/web test refund-same-instant
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { claimRefundKey, settleRefundKey } from '../../../../supabase/functions/_shared/payments/record-request-key';

/** Just enough of supabase-js for refund_request_claims, with its primary key (tenant, key). */
function fakeClaims() {
  const rows: Record<string, unknown>[] = [];
  const match = (filters: [string, unknown][]) => (r: Record<string, unknown>) => filters.every(([k, v]) => r[k] === v);
  const client = {
    from: () => {
      const filters: [string, unknown][] = [];
      let op: 'select' | 'update' | 'delete' = 'select';
      let patch: Record<string, unknown> = {};
      const q = {
        insert: async (row: Record<string, unknown>) => {
          if (rows.some((r) => r.tenant_id === row.tenant_id && r.request_key === row.request_key)) {
            return { error: { code: '23505', message: 'duplicate key value violates unique constraint "refund_request_claims_pkey"' } };
          }
          rows.push({ state: 'working', payment_id: null, ...row });
          return { error: null };
        },
        select: () => q,
        update: (p: Record<string, unknown>) => ((op = 'update'), (patch = p), q),
        delete: () => ((op = 'delete'), q),
        eq: (k: string, v: unknown) => (filters.push([k, v]), q),
        maybeSingle: async () => ({ data: rows.find(match(filters)) ?? null, error: null }),
        then: (resolve: (v: unknown) => void) => {
          if (op === 'update') rows.filter(match(filters)).forEach((r) => Object.assign(r, patch));
          if (op === 'delete') for (let i = rows.length - 1; i >= 0; i--) if (match(filters)(rows[i])) rows.splice(i, 1);
          resolve({ data: null, error: null });
        },
      };
      return q;
    },
  };
  return { client: client as never, rows };
}

const T = 'studio-a';
const KEY = '11111111-1111-4111-8111-111111111111';

describe('a refund pressed twice at the same instant gives back once', () => {
  it('the second press finds the claim before any money moves', async () => {
    const db = fakeClaims();
    const [a, b] = await Promise.all([
      claimRefundKey(db.client, { tenantId: T, key: KEY, originalPaymentId: 'pay-1' }),
      claimRefundKey(db.client, { tenantId: T, key: KEY, originalPaymentId: 'pay-1' }),
    ]);
    expect([a.claimed, b.claimed].sort()).toEqual([false, true]);
    expect(db.rows).toHaveLength(1);
  });

  it('done: the same key again is the refund already made', async () => {
    const db = fakeClaims();
    await claimRefundKey(db.client, { tenantId: T, key: KEY, originalPaymentId: 'pay-1' });
    await settleRefundKey(db.client, { tenantId: T, key: KEY, outcome: 'done', paymentId: 'refund-1' });
    expect(await claimRefundKey(db.client, { tenantId: T, key: KEY, originalPaymentId: 'pay-1' })).toEqual({
      claimed: false,
      state: 'done',
      paymentId: 'refund-1',
    });
  });

  it('unsure: never tried again by itself; a clear "no" frees the key', async () => {
    const db = fakeClaims();
    await claimRefundKey(db.client, { tenantId: T, key: KEY, originalPaymentId: 'pay-1' });
    await settleRefundKey(db.client, { tenantId: T, key: KEY, outcome: 'unsure' });
    expect(await claimRefundKey(db.client, { tenantId: T, key: KEY, originalPaymentId: 'pay-1' })).toMatchObject({ claimed: false, state: 'unsure' });

    const other = '22222222-2222-4222-8222-222222222222';
    await claimRefundKey(db.client, { tenantId: T, key: other, originalPaymentId: 'pay-1' });
    await settleRefundKey(db.client, { tenantId: T, key: other, outcome: 'free' });
    expect(await claimRefundKey(db.client, { tenantId: T, key: other, originalPaymentId: 'pay-1' })).toEqual({ claimed: true });
  });

  it('process-refund claims the key before the refund, and only a clear "no" frees it', () => {
    // The press is handled in process-refund-request.ts (moved there 1 Jan 2027 to be run for real).
    const src = readFileSync(resolve(__dirname, '../../../../supabase/functions/_shared/payments/process-refund-request.ts'), 'utf8');
    const claim = src.indexOf('claimRefundKey(service');
    expect(claim).toBeGreaterThan(-1);
    expect(claim).toBeLessThan(src.indexOf('refundPayment(service'));
    expect(src).toMatch(/nothingMoved[\s\S]*not_refundable[\s\S]*invalid_amount[\s\S]*manual_required/);
    expect(src).toMatch(/"unsure"/);
  });
});
