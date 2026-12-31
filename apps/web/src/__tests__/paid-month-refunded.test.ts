/**
 * A month paid and then partly or fully refunded was charged again (bug, 31 Dec 2026). Before
 * each automatic monthly charge, finishPaidMonth looks for the month's payment so a month that is
 * already paid is never charged twice. It read only 'succeeded' payments, so once part of the
 * month was given back ('partially_refunded') or all of it ('refunded'), it found nothing and the
 * card was charged for the month again. A refund settles its part of a month (coordinator for the
 * owner, 31 Dec 2026), so a refunded month is still a paid month.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';

const finalisePayment = vi.fn(async () => undefined);
vi.mock('../../../../supabase/functions/_shared/payments/finalise-payment.ts', () => ({ finalisePayment }));
const advanceBillingSchedule = vi.fn(async () => undefined);
vi.mock('../../../../supabase/functions/_shared/payments/advance-billing-schedule.ts', () => ({ advanceBillingSchedule }));

import { finishPaidMonth } from '../../../../supabase/functions/_shared/payments/paid-month';
import { manualRenewalRef } from '../../../../supabase/functions/_shared/payments/period-paid';

type Row = Record<string, unknown>;

/** The payments and takbull_orders reads finishPaidMonth makes, over these rows. */
function service(tables: Record<string, Row[]>) {
  return {
    from: (table: string) => {
      const filters: Array<(r: Row) => boolean> = [];
      const q = {
        select: () => q,
        eq: (k: string, v: unknown) => (filters.push((r) => r[k] === v), q),
        in: (k: string, v: unknown[]) => (filters.push((r) => v.includes(r[k])), q),
        order: () => q,
        limit: () => q,
        then: (resolve: (v: unknown) => unknown) =>
          resolve({ data: (tables[table] ?? []).filter((r) => filters.every((f) => f(r))), error: null }),
      };
      return q;
    },
  } as unknown as SupabaseClient;
}

const schedule = { id: 's1', engagement_id: 'e1', tenant_id: 't1' };
const paidByHand = (status: string): Row => ({
  id: 'p1',
  engagement_id: 'e1',
  charge_type: 'renewal',
  provider: 'manual',
  provider_payment_ref: manualRenewalRef('s1', '2026-12'),
  status,
});

beforeEach(() => {
  finalisePayment.mockClear();
  advanceBillingSchedule.mockClear();
});

describe('a paid month is never charged again', () => {
  it('a paid month is finished, not charged', async () => {
    expect(await finishPaidMonth(service({ payments: [paidByHand('succeeded')] }), schedule as never, '2026-12')).toBe(true);
    expect(finalisePayment).toHaveBeenCalledTimes(1);
  });

  for (const status of ['partially_refunded', 'refunded']) {
    it(`a month paid and then ${status.replace('_', ' ')} is still paid: not charged again, no new email or receipt`, async () => {
      expect(await finishPaidMonth(service({ payments: [paidByHand(status)] }), schedule as never, '2026-12')).toBe(true);
      expect(advanceBillingSchedule).toHaveBeenCalledWith(expect.anything(), 's1', expect.any(Date), { paidForPeriod: '2026-12' });
      expect(finalisePayment).not.toHaveBeenCalled();
    });
  }

  it('a card payment for the month, part refunded, is still found through its order', async () => {
    const tables = {
      payments: [{ ...paidByHand('partially_refunded'), provider: 'takbull', provider_payment_ref: 'tb-1' }],
      takbull_orders: [{ payment_id: 'p1', paid_for_period: '2026-12' }],
    };
    expect(await finishPaidMonth(service(tables), schedule as never, '2026-12')).toBe(true);
  });

  it('a failed or pending payment is not a paid month', async () => {
    for (const status of ['failed', 'pending']) {
      expect(await finishPaidMonth(service({ payments: [paidByHand(status)] }), schedule as never, '2026-12')).toBe(false);
    }
    expect(finalisePayment).not.toHaveBeenCalled();
    expect(advanceBillingSchedule).not.toHaveBeenCalled();
  });
});
