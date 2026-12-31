/**
 * A paid trial class comes off the term price (31 Dec 2026): what the client kept. A trial refunded
 * in part ('partially_refunded') was left out, so the part they kept never came off; the
 * coordinator chose for the owner that what was kept comes off. A trial refunded in full takes off
 * nothing, and the credit never takes the price below 0 (termPricing's own rule).
 */
import { describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { paidTrial } from '../../../../supabase/functions/_shared/payments/term-price';

type Row = Record<string, unknown>;

function service(tables: Record<string, Row[]>) {
  return {
    from: (table: string) => {
      const filters: Array<(r: Row) => boolean> = [];
      const q = {
        select: () => q,
        eq: (k: string, v: unknown) => (filters.push((r) => r[k] === v), q),
        neq: (k: string, v: unknown) => (filters.push((r) => r[k] !== v), q),
        in: (k: string, v: unknown[]) => (filters.push((r) => v.includes(r[k])), q),
        not: (k: string, _op: string, v: unknown) => (filters.push((r) => r[k] !== v), q),
        order: () => q,
        then: (resolve: (v: unknown) => unknown) =>
          resolve({ data: (tables[table] ?? []).filter((r) => filters.every((f) => f(r))), error: null }),
      };
      return q;
    },
  } as unknown as SupabaseClient;
}

const input = { tenantId: 't1', engagementId: 'e2', personId: 'c1', trialOfferingId: 'trial' };
const trial = (over: Row): Row => ({
  id: 'p1',
  charge_type: 'initial',
  tenant_id: 't1',
  person_id: 'c1',
  offering_id: 'trial',
  status: 'succeeded',
  total_amount_minor: 5000,
  refund_amount_minor: null,
  paid_at: '2026-12-01T08:00:00Z',
  ...over,
});

describe('a paid trial comes off the term price by what the client kept', () => {
  it('a paid trial comes off in full', async () => {
    expect(await paidTrial(service({ payments: [trial({})] }), input)).toEqual({ paymentId: 'p1', amountMinor: 5000 });
  });

  it('a trial refunded in part: what was kept comes off', async () => {
    const out = await paidTrial(service({ payments: [trial({ status: 'partially_refunded', refund_amount_minor: 2000 })] }), input);
    expect(out).toEqual({ paymentId: 'p1', amountMinor: 3000 });
  });

  it('a trial refunded in full takes off nothing', async () => {
    expect(await paidTrial(service({ payments: [trial({ status: 'refunded', refund_amount_minor: 5000 })] }), input)).toBeNull();
  });

  it('a failed, pending or disputed trial payment takes off nothing', async () => {
    for (const status of ['failed', 'pending', 'disputed']) {
      expect(await paidTrial(service({ payments: [trial({ status })] }), input)).toBeNull();
    }
  });

  it('a failed read stops instead of pricing without the trial', async () => {
    const failing = {
      from: () => {
        const q = { select: () => q, eq: () => q, neq: () => q, in: () => q, order: () => q,
          then: (resolve: (v: unknown) => unknown) => resolve({ data: null, error: { message: 'timeout' } }) };
        return q;
      },
    } as unknown as SupabaseClient;
    await expect(paidTrial(failing, input)).rejects.toThrow(/paid trial classes/);
  });
});
