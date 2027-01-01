/**
 * #1388: a renewal that didn't say which month it paid was matched to today's month in UTC. At
 * 00:30 on the 1st in Israel, UTC is still the month before, so the plan stayed on the month just
 * paid and the next night could charge it again. It now pays the month the plan is on, saved on
 * the payment, so a second delivery of the same payment never moves the plan twice.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { enqueueDocument } = vi.hoisted(() => ({ enqueueDocument: vi.fn() }));
vi.mock('../../../../supabase/functions/_shared/enqueue-document.ts', () => ({ enqueueDocument }));

import { finalisePayment } from '../../../../supabase/functions/_shared/payments/finalise-payment.ts';
import { advanceBillingSchedule } from '../../../../supabase/functions/_shared/payments/advance-billing-schedule.ts';

type Row = Record<string, unknown>;
interface Db { payments: Row; billing_schedules: Row; failRead?: string; failSave?: string }

/** A small in-memory stand-in for the two rows this touches. */
function makeService(db: Db) {
  const from = (table: string) => {
    const filters: Array<(r: Row) => boolean> = [];
    let patch: Row | null = null;
    const row = () => (table === 'payments' ? db.payments : table === 'billing_schedules' ? db.billing_schedules : null);
    const read = async () => {
      if (db.failRead === table) return { data: null, error: { code: 'XX000', message: 'read failed' } };
      if (table === 'audit_log') return { data: { id: 'audit-1' }, error: null };
      const r = row();
      return { data: r && filters.every((f) => f(r)) ? { ...r } : null, error: null };
    };
    const chain: Record<string, unknown> = {
      select: () => chain,
      insert: async () => ({ data: null, error: null }),
      update: (p: Row) => { patch = p; return chain; },
      eq: (col: string, v: unknown) => { filters.push((r) => r[col] === v); return chain; },
      is: (col: string, v: unknown) => { filters.push((r) => (r[col] ?? null) === v); return chain; },
      in: () => chain, lt: () => chain, order: () => chain, limit: () => chain,
      maybeSingle: read,
      single: read,
      then: (ok: (v: unknown) => void) => {
        if (patch && db.failSave === table) return ok({ error: { code: 'XX000', message: 'save failed' } });
        const r = row();
        if (patch && r && filters.every((f) => f(r))) Object.assign(r, patch);
        return ok({ data: null, error: null });
      },
    };
    return chain;
  };
  return { from } as never;
}

const params = {
  tenantId: '00000000-0000-0000-0000-0000000000aa',
  paymentRow: { id: 'pay-1', engagement_id: 'eng-1', charge_type: 'renewal' },
  engagementId: 'eng-1',
  chargeType: 'renewal' as const,
  billingScheduleId: 'bs-1',
  skipDocumentEnqueue: true,
};

let db: Db;
beforeEach(() => {
  // 00:30 on 1 Feb in Israel is still 31 Jan in UTC.
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2027-01-31T22:30:00Z'));
  db = {
    payments: { id: 'pay-1', external_document_id: 'DOC-1', paid_for_period: null },
    billing_schedules: { id: 'bs-1', engagement_id: 'eng-1', next_billing_date: '2027-02-01', last_period: null },
  };
});
afterEach(() => vi.useRealTimers());

describe('#1388 a renewal that does not say its month pays the month the plan is on', () => {
  it('just after midnight on the 1st, the month just paid moves the plan on once', async () => {
    await finalisePayment(makeService(db), params);
    expect(db.billing_schedules.next_billing_date).toBe('2027-03-01');
    expect(db.payments.paid_for_period).toBe('2027-02');
  });

  it('the same payment delivered again never moves the plan a second time', async () => {
    await finalisePayment(makeService(db), params);
    await finalisePayment(makeService(db), params);
    expect(db.billing_schedules.next_billing_date).toBe('2027-03-01');
    expect(db.payments.paid_for_period).toBe('2027-02');
  });

  it('a month the provider gives wins, and a month already past leaves the plan alone', async () => {
    await finalisePayment(makeService(db), { ...params, paidForPeriod: '2027-01' });
    expect(db.billing_schedules.next_billing_date).toBe('2027-02-01');
    await advanceBillingSchedule(makeService(db), 'bs-1', new Date(), { paidForPeriod: '2027-02' });
    expect(db.billing_schedules.next_billing_date).toBe('2027-03-01');
  });

  it('the same near midnight in summer time and on the last day of the year', async () => {
    vi.setSystemTime(new Date('2027-06-30T21:15:00Z'));
    db.billing_schedules.next_billing_date = '2027-07-01';
    await finalisePayment(makeService(db), params);
    expect(db.billing_schedules.next_billing_date).toBe('2027-08-01');
    vi.setSystemTime(new Date('2027-12-31T22:10:00Z'));
    db.payments = { id: 'pay-1', external_document_id: 'DOC-1', paid_for_period: null };
    db.billing_schedules.next_billing_date = '2028-01-01';
    await finalisePayment(makeService(db), params);
    expect(db.billing_schedules.next_billing_date).toBe('2028-02-01');
  });

  it('when the month cannot be read or saved, it stops and the plan stays where it was', async () => {
    await expect(finalisePayment(makeService({ ...db, failRead: 'payments' }), params)).rejects.toThrow();
    await expect(finalisePayment(makeService({ ...db, failSave: 'payments' }), params)).rejects.toThrow();
    expect(db.billing_schedules.next_billing_date).toBe('2027-02-01');
  });
});
