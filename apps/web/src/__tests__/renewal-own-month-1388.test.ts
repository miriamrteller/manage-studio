/**
 * #1388: a renewal that didn't say which month it paid was matched to today's month in UTC. At
 * 00:30 on the 1st in Israel, UTC is still the month before, so the plan stayed on the month just
 * paid and the next night could charge it again. Now every renewal charge carries its month, saved
 * on the payment; one started before that pays the month the plan is on, the first time only.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { enqueueDocument } = vi.hoisted(() => ({ enqueueDocument: vi.fn() }));
vi.mock('../../../../supabase/functions/_shared/enqueue-document.ts', () => ({ enqueueDocument }));

import { finalisePayment } from '../../../../supabase/functions/_shared/payments/finalise-payment.ts';
import { advanceBillingSchedule } from '../../../../supabase/functions/_shared/payments/advance-billing-schedule.ts';
import { handlePaymentEventInternal } from '../../../../supabase/functions/_shared/payments/handle-payment-event.ts';
import { chargeKeyPeriod, renewalIdempotencyKey } from '../../../../supabase/functions/_shared/payments/billing-time.ts';
import { buildChargeMetadata } from '../../../../supabase/functions/_shared/payments/providers/mock.ts';

type Row = Record<string, unknown>;
interface Db {
  payments: Row[];
  billing_schedules: Row;
  audited: Set<string>;
  failRead?: string;
  failSave?: string;
}

const TENANT = '00000000-0000-0000-0000-0000000000aa';
const ENG = '0b7c4a52-3d1e-4f6a-9b8c-2e5d7f1a3c90';
const SCHED = '1c8d5b63-4e2f-4a7b-8c9d-3f6e8a2b4d01';
const ACCOUNT = '2d9e6c74-5f3a-4b8c-9dae-4a7f9b3c5e12';

/** A small in-memory stand-in for the rows this touches. */
function makeService(db: Db) {
  const from = (table: string) => {
    const filters: Array<(r: Row) => boolean> = [];
    let patch: Row | null = null;
    let inserted: Row | null = null;
    const rows = (): Row[] =>
      table === 'payments' ? db.payments : table === 'billing_schedules' ? [db.billing_schedules]
        : table === 'audit_log' ? [...db.audited].map((entity_id) => ({ entity_id }))
        : table === 'engagements' ? [{ id: ENG, person_id: ENG, offering_id: ENG, billing_account_id: ACCOUNT }]
        : table === 'people' ? [{ id: ENG, account_id: null }] : [];
    const read = async () => {
      if (db.failRead === table) return { data: null, error: { code: 'XX000', message: 'read failed' } };
      if (inserted) return { data: { ...inserted }, error: null };
      const r = rows().find((x) => filters.every((f) => f(x)));
      return { data: r ? { ...r } : null, error: null };
    };
    const chain: Record<string, unknown> = {
      select: () => chain,
      insert: (row: Row) => {
        if (table === 'audit_log') { db.audited.add(row.entity_id as string); return Promise.resolve({ error: null }); }
        if (table === 'payments') { inserted = { id: `pay-${db.payments.length + 1}`, ...row }; db.payments.push(inserted); }
        return chain;
      },
      update: (p: Row) => { patch = p; return chain; },
      eq: (col: string, v: unknown) => { filters.push((r) => col === 'tenant_id' || col === 'action' || r[col] === v); return chain; },
      is: (col: string, v: unknown) => { filters.push((r) => (r[col] ?? null) === v); return chain; },
      in: () => chain, lt: () => chain, order: () => chain, limit: () => chain,
      maybeSingle: read,
      single: read,
      then: (ok: (v: unknown) => void) => {
        if (patch && db.failSave === table) return ok({ error: { code: 'XX000', message: 'save failed' } });
        if (patch) for (const r of rows()) if (filters.every((f) => f(r))) Object.assign(r, patch);
        return ok({ data: null, error: null });
      },
    };
    return chain;
  };
  return { from } as never;
}

const params = {
  tenantId: TENANT,
  paymentRow: { id: 'pay-1', engagement_id: ENG, charge_type: 'renewal' },
  engagementId: ENG,
  chargeType: 'renewal' as const,
  billingScheduleId: SCHED,
  skipDocumentEnqueue: true,
};

function renewalEvent(ref: string, month?: string) {
  return {
    type: 'payment.succeeded' as const,
    providerPaymentRef: ref,
    metadata: buildChargeMetadata({
      tenantId: TENANT, engagementId: ENG, billingAccountId: ACCOUNT, offeringId: ENG, personId: ENG,
      vatRate: 0, pretaxMinor: 0, vatMinor: 0, totalMinor: 30000, chargeType: 'renewal',
      billingScheduleId: SCHED, paidForPeriod: month,
    }),
    amountMinor: 30000, currency: 'ILS', pretaxAmountMinor: 30000, vatAmountMinor: 0, vatRate: 0,
  };
}

let db: Db;
beforeEach(() => {
  // 00:30 on 1 Feb in Israel is still 31 Jan in UTC.
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2027-01-31T22:30:00Z'));
  db = {
    payments: [{ id: 'pay-1', external_document_id: 'DOC-1', paid_for_period: null }],
    billing_schedules: { id: SCHED, engagement_id: ENG, next_billing_date: '2027-02-01', last_period: null },
    audited: new Set(),
  };
});
afterEach(() => vi.useRealTimers());

describe('#1388 a renewal pays the month it was charged for, never today\'s month', () => {
  it('just after midnight on the 1st, the month just paid moves the plan on once', async () => {
    await finalisePayment(makeService(db), params);
    expect(db.billing_schedules.next_billing_date).toBe('2027-03-01');
    expect(db.payments[0].paid_for_period).toBe('2027-02');
  });

  it('the same payment delivered again, one after the other or at once, moves the plan only once', async () => {
    await Promise.all([finalisePayment(makeService(db), params), finalisePayment(makeService(db), params)]);
    await finalisePayment(makeService(db), params);
    expect(db.billing_schedules.next_billing_date).toBe('2027-03-01');
    expect(db.payments[0].paid_for_period).toBe('2027-02');
  });

  it('a card notice that arrives after the month was recorded by hand leaves the plan alone', async () => {
    // The nightly run charged February; the studio then recorded February by hand (plan on March).
    db.billing_schedules.next_billing_date = '2027-03-01';
    db.payments = [];
    const ref = renewalIdempotencyKey(ENG, '2027-02');
    await handlePaymentEventInternal(makeService(db), renewalEvent(ref, '2027-02') as never, 'mock');
    expect(db.billing_schedules.next_billing_date).toBe('2027-03-01');
    expect(db.payments[0].paid_for_period).toBe('2027-02');
    // Without the month in the charge details, the charge key still names it.
    db.payments = [];
    await handlePaymentEventInternal(makeService(db), renewalEvent(ref) as never, 'mock');
    expect(db.billing_schedules.next_billing_date).toBe('2027-03-01');
    expect(db.payments[0].paid_for_period).toBe('2027-02');
  });

  it('a card notice for the month due moves the plan on, and its second delivery does not', async () => {
    db.payments = [];
    const event = renewalEvent(renewalIdempotencyKey(ENG, '2027-02'), '2027-02');
    await handlePaymentEventInternal(makeService(db), event as never, 'mock');
    await handlePaymentEventInternal(makeService(db), event as never, 'mock');
    expect(db.billing_schedules.next_billing_date).toBe('2027-03-01');
    expect(db.payments).toHaveLength(1);
  });

  it('a payment finished before, with no month saved, never moves the plan when delivered again', async () => {
    db.audited.add('pay-1');
    await finalisePayment(makeService(db), params);
    expect(db.billing_schedules.next_billing_date).toBe('2027-02-01');
    expect(db.payments[0].paid_for_period).toBeNull();
  });

  it('a month given wins, and a month already past leaves the plan alone', async () => {
    await finalisePayment(makeService(db), { ...params, paidForPeriod: '2027-01' });
    expect(db.billing_schedules.next_billing_date).toBe('2027-02-01');
    await advanceBillingSchedule(makeService(db), SCHED, new Date(), { paidForPeriod: '2027-02' });
    expect(db.billing_schedules.next_billing_date).toBe('2027-03-01');
  });

  it('the same near midnight in summer time and on the last day of the year', async () => {
    vi.setSystemTime(new Date('2027-06-30T21:15:00Z'));
    db.billing_schedules.next_billing_date = '2027-07-01';
    await finalisePayment(makeService(db), params);
    expect(db.billing_schedules.next_billing_date).toBe('2027-08-01');
    vi.setSystemTime(new Date('2027-12-31T22:10:00Z'));
    db.payments = [{ id: 'pay-1', external_document_id: 'DOC-1', paid_for_period: null }];
    db.audited.clear();
    db.billing_schedules.next_billing_date = '2028-01-01';
    await finalisePayment(makeService(db), params);
    expect(db.billing_schedules.next_billing_date).toBe('2028-02-01');
  });

  it('when the month cannot be read or saved, it stops and the plan stays where it was', async () => {
    await expect(finalisePayment(makeService({ ...db, failRead: 'payments' }), params)).rejects.toThrow();
    await expect(finalisePayment(makeService({ ...db, failSave: 'payments' }), params)).rejects.toThrow();
    await expect(finalisePayment(makeService({ ...db, failRead: 'audit_log' }), params)).rejects.toThrow();
    expect(db.billing_schedules.next_billing_date).toBe('2027-02-01');
    expect(db.audited.size).toBe(0);
  });

  it('reads the month from renewal and card link keys only', () => {
    expect(chargeKeyPeriod(renewalIdempotencyKey(ENG, '2027-02'))).toBe('2027-02');
    expect(chargeKeyPeriod(`${renewalIdempotencyKey(ENG, '2027-02')}-a1`)).toBe('2027-02');
    expect(chargeKeyPeriod(`cardlink_${SCHED}_2027-11`)).toBe('2027-11');
    expect(chargeKeyPeriod('renewal-eng-1-2027-02')).toBeNull();
    expect(chargeKeyPeriod('icount_pending_x')).toBeNull();
  });
});
