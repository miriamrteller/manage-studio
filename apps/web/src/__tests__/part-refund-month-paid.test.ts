/**
 * A part refund made a month look unpaid (bug, 31 Dec 2026). periodPaid read only 'succeeded'
 * payments, so a month payment with part of it given back ('partially_refunded') dropped out: the
 * month looked unpaid and the whole price was offered again. A failed read also looked like
 * "nothing paid". Now every payment where money moved counts, and a refund settles its part
 * (coordinator for the owner, 31 Dec 2026): it is not owed again. A failed read stops.
 */
import { describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { periodPaid } from '../../../../supabase/functions/_shared/payments/period-paid';

type Row = Record<string, unknown>;

/** The one query periodPaid makes, over these rows; or a failed answer. */
function service(rows: Row[], failed = false) {
  const filters: Array<(r: Row) => boolean> = [];
  const q = {
    select: () => q,
    eq: (k: string, v: unknown) => (filters.push((r) => r[k] === v), q),
    in: (k: string, v: unknown[]) => (filters.push((r) => v.includes(r[k])), q),
    then: (resolve: (v: unknown) => unknown) =>
      resolve(failed ? { data: null, error: { message: 'timeout' } } : { data: rows.filter((r) => filters.every((f) => f(r))), error: null }),
  };
  return { from: () => q } as unknown as SupabaseClient;
}

const month = (over: Row): Row => ({
  engagement_id: 'e1',
  paid_for_period: '2026-12',
  charge_type: 'renewal',
  status: 'succeeded',
  total_amount_minor: 30000,
  refund_amount_minor: null,
  period_due_minor: 30000,
  created_at: '2026-12-01T08:00:00Z',
  ...over,
});

describe('what is already paid for a month', () => {
  it('a paid month with no refund is paid', async () => {
    expect(await periodPaid(service([month({})]), 'e1', '2026-12')).toEqual({ paidMinor: 30000, dueMinor: 30000, chargeType: 'renewal' });
  });

  it('a part refund settles its part: the month stays paid and nothing is asked again', async () => {
    const out = await periodPaid(service([month({ status: 'partially_refunded', refund_amount_minor: 10000 })]), 'e1', '2026-12');
    expect(out).toEqual({ paidMinor: 30000, dueMinor: 30000, chargeType: 'renewal' });
  });

  it('a full refund settles the month too: it is not chased again', async () => {
    const out = await periodPaid(service([month({ status: 'refunded', refund_amount_minor: 30000 })]), 'e1', '2026-12');
    expect(out).toEqual({ paidMinor: 30000, dueMinor: 30000, chargeType: 'renewal' });
  });

  it('parts add up; failed, pending and refund rows never count', async () => {
    const out = await periodPaid(
      service([
        month({ total_amount_minor: 10000, created_at: '2026-12-01T08:00:00Z' }),
        month({ total_amount_minor: 5000, status: 'partially_refunded', refund_amount_minor: 1000, created_at: '2026-12-02T08:00:00Z' }),
        month({ total_amount_minor: 9000, status: 'failed' }),
        month({ total_amount_minor: 9000, status: 'pending' }),
        month({ total_amount_minor: -1000, charge_type: 'refund' }),
      ]),
      'e1',
      '2026-12',
    );
    expect(out.paidMinor).toBe(15000);
  });

  it('a failed read stops instead of saying nothing is paid', async () => {
    await expect(periodPaid(service([], true), 'e1', '2026-12')).rejects.toThrow(/already paid for the month/);
  });

  it('asking twice gives the same answer', async () => {
    const svc = service([month({ status: 'partially_refunded', refund_amount_minor: 10000 })]);
    expect(await periodPaid(svc, 'e1', '2026-12')).toEqual(await periodPaid(svc, 'e1', '2026-12'));
  });
});
