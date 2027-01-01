/**
 * A saved-card month that Takbull answered "paid", but that we couldn't save, is saved by the
 * next monthly run from that recorded answer (the payment.charge_unclear note with charged: true).
 * It never charges again, saves the payment once, makes no second document (Takbull made it with
 * the charge), and leaves alone any attempt whose answer wasn't clearly paid.
 *
 * Every Takbull answer here is MOCKED (MockTakbullApi).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { makeFakeSupabase } from '../test/fakeSupabase';

vi.mock('../../../../supabase/functions/_shared/payments/finalise-payment.ts', () => ({
  finalisePayment: vi.fn(async () => undefined),
}));

import { takbullRenewalKey, TakbullPaymentProvider } from '../../../../supabase/functions/_shared/payments/providers/takbull';
import { TakbullDuplicateChargeError } from '../../../../supabase/functions/_shared/payments/takbull/pending-charge';
import { MockTakbullApi } from '../../../../supabase/functions/_shared/payments/takbull/mock';
import { TakbullApiError } from '../../../../supabase/functions/_shared/payments/takbull/client';

const TENANT = '00000000-0000-4000-8000-0000000000aa';
const ENGAGEMENT = '00000000-0000-4000-8000-0000000000e1';
const BILLING = '00000000-0000-4000-8000-0000000000b1';
const PERSON = '00000000-0000-4000-8000-0000000000c1';
const SCHEDULE = '00000000-0000-4000-8000-0000000000d1';
const metadata = {
  tenant_id: TENANT, engagement_id: ENGAGEMENT, billing_account_id: BILLING, charge_type: 'renewal' as const,
  billing_schedule_id: SCHEDULE, person_id: PERSON, total_amount_minor: '30000',
};
const KEY = takbullRenewalKey(`renewal-${ENGAGEMENT}-2026-12`, 0);

type Client = ReturnType<typeof makeFakeSupabase>['client'];
const refusal = { message: 'database down' };
/** A query whose every step answers with an error. */
function brokenQuery(): unknown {
  const answer = { data: null, error: refusal };
  const q: Record<string, unknown> = {};
  for (const step of ['select', 'eq', 'order', 'limit', 'in', 'gte', 'lte']) q[step] = () => q;
  q.maybeSingle = async () => answer;
  q.single = async () => answer;
  q.then = (ok: (v: unknown) => unknown) => Promise.resolve(answer).then(ok);
  return q;
}
/** The database refuses: the next `saves` saves of a paid payment, and reads of the notes while `notesDown`. */
function flaky(client: Client, opts: { saves?: number; notesDown?: () => boolean }) {
  let saves = opts.saves ?? 0;
  return {
    ...client,
    from(table: string) {
      if (table === 'audit_log' && opts.notesDown?.()) {
        const q = client.from(table);
        return Object.assign(q, { select: () => brokenQuery() });
      }
      const q = client.from(table);
      if (table !== 'payments') return q;
      const update = q.update.bind(q);
      return Object.assign(q, {
        update: (payload: Record<string, unknown>) => {
          if (payload.status === 'succeeded' && saves > 0) {
            saves -= 1;
            return brokenQuery();
          }
          return update(payload);
        },
      });
    },
  };
}

function seed() {
  return makeFakeSupabase({
    tenants: [{ id: TENANT, language_default: 'he', takbull_document_type: 320, currency: 'ILS', payment_provider: 'takbull' }],
    engagements: [{ id: ENGAGEMENT, person_id: PERSON, billing_account_id: BILLING, provider_customer_ref: null }],
    people: [{ id: PERSON, account_id: null, name: 'Parent', email: 'parent@x.test', emergency_contact_phone: null }],
    billing_accounts: [{ id: BILLING, person_id: PERSON, account_id: null, business_tax_id: null }],
    payments: [], takbull_orders: [], audit_log: [], payment_method_tokens: [], document_queue: [],
  });
}

function charge(client: unknown, api: MockTakbullApi, finalise: ReturnType<typeof vi.fn>) {
  const p = new TakbullPaymentProvider(client as never, async () => api, finalise as never);
  return p.chargeWithToken({ lineItem: { name: 'Ballet' }, amountMinor: 30000, currency: 'ILS', idempotencyKey: KEY, metadata, savedToken: 'tok-saved' });
}

beforeEach(() => {
  vi.stubEnv('SUPABASE_URL', 'https://proj.supabase.co');
  vi.stubEnv('APP_URL', 'https://studio.test');
});

describe('a month Takbull charged but we could not save', () => {
  it('is saved by the next run, from Takbull\'s recorded answer, without charging again', async () => {
    const { db, client } = seed();
    const api = new MockTakbullApi();
    const finalise = vi.fn(async () => undefined);
    // Takbull says paid; both tries to save it fail.
    await charge(flaky(client, { saves: 2 }), api, finalise);
    expect(db.tables.payments[0].status).toBe('pending');
    const note = db.tables.audit_log.find((r) => r.action === 'payment.charge_unclear');
    expect(note?.after_state).toMatchObject({ charged: true, order_ref: 'takbull_order_700001' });
    const paidAt = (note?.after_state as { paid_at: string }).paid_at;
    expect(finalise).not.toHaveBeenCalled();

    // The next run: nothing is sent to Takbull, the payment is saved as paid when Takbull said.
    await expect(charge(client, api, finalise)).rejects.toBeInstanceOf(TakbullDuplicateChargeError);
    expect(api.tokenCharges).toHaveLength(1);
    expect(db.tables.payments).toHaveLength(1);
    expect(db.tables.payments[0]).toMatchObject({
      status: 'succeeded', provider_payment_ref: 'takbull_order_700001', payment_method: 'card', paid_at: paidAt,
    });
    expect(finalise).toHaveBeenCalledTimes(1);
    // Takbull made the document with the charge: nothing more is queued.
    expect(finalise).toHaveBeenCalledWith(client, expect.objectContaining({
      paidForPeriod: '2026-12', billingScheduleId: SCHEDULE, skipDocumentEnqueue: true,
    }));
    expect(db.tables.document_queue).toHaveLength(0);
  });

  it('refuses: an attempt with no clear answer stays waiting and is never saved as paid', async () => {
    const { db, client } = seed();
    const api = new MockTakbullApi();
    api.nextTokenAnswer = new TakbullApiError('timed out', { endpoint: 'ChargeToken', retryable: true });
    const finalise = vi.fn(async () => undefined);
    await charge(client, api, finalise);
    await expect(charge(client, api, finalise)).rejects.toBeInstanceOf(TakbullDuplicateChargeError);
    expect(api.tokenCharges).toHaveLength(1);
    expect(db.tables.payments[0].status).toBe('pending');
    expect(finalise).not.toHaveBeenCalled();
  });

  it('a failed read of Takbull\'s answer stops the run for this plan, with nothing charged or saved', async () => {
    const { db, client } = seed();
    const api = new MockTakbullApi();
    const finalise = vi.fn(async () => undefined);
    await charge(flaky(client, { saves: 2 }), api, finalise);
    await expect(charge(flaky(client, { notesDown: () => true }), api, finalise)).rejects.toThrow(/Takbull's answer/);
    await expect(charge(flaky(client, { notesDown: () => true }), api, finalise)).rejects.not.toBeInstanceOf(TakbullDuplicateChargeError);
    expect(api.tokenCharges).toHaveLength(1);
    expect(db.tables.payments[0].status).toBe('pending');
    expect(finalise).not.toHaveBeenCalled();
  });

  it('two runs at once save it once, and a later run charges nothing', async () => {
    const { db, client } = seed();
    const api = new MockTakbullApi();
    const finalise = vi.fn(async () => undefined);
    await charge(flaky(client, { saves: 2 }), api, finalise);
    const runs = await Promise.allSettled([charge(client, api, finalise), charge(client, api, finalise)]);
    expect(runs.every((r) => r.status === 'rejected' && r.reason instanceof TakbullDuplicateChargeError)).toBe(true);
    expect(db.tables.payments).toHaveLength(1);
    expect(db.tables.payments[0].status).toBe('succeeded');
    // Only the run that saved it moves the plan on (the save waits for "pending").
    expect(finalise).toHaveBeenCalledTimes(1);

    await expect(charge(client, api, finalise)).rejects.toBeInstanceOf(TakbullDuplicateChargeError);
    expect(api.tokenCharges).toHaveLength(1);
    expect(db.tables.payments).toHaveLength(1);
  });
});
