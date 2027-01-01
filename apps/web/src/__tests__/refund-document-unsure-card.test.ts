/**
 * An unclear refund document (credit document) shows the receipt's "did you find it?" check, in the
 * same place on the refund, in refund words (coordinator, 1 Jan 2027). Found: it's in the service.
 * Not there: the queue makes it once. It is never made again by itself.
 * Run: pnpm -C apps/web test refund-document-unsure-card.test.ts
 */
import { describe, expect, it } from 'vitest';
import { makeFakeSupabase } from '../test/fakeSupabase';
import { receiptBox } from '@shared/paymentReceipt';
import { paymentsNeedingReceipt } from '@shared/paymentsTodo';
import { handleStudioReceiptAction, PaymentReceiptRequestSchema } from '../../../../supabase/functions/_shared/payments/payment-receipt.ts';
import en from '../i18n/en.json';
import he from '../i18n/he.json';

const TENANT = '00000000-0000-0000-0000-0000000000aa';
const REFUND = '00000000-0000-4000-8000-0000000000b1';
const unsureRow = { id: 'q1', tenant_id: TENANT, payment_id: REFUND, document_kind: 'refund', status: 'unsure', attempts: 3,
  created_at: '2027-01-01T10:00:00Z', last_error: 'no answer' };

function refundPayment(queue: Record<string, unknown>[]) {
  return {
    id: REFUND, tenant_id: TENANT, person_id: null, provider: 'manual', payment_method: 'cash', total_amount_minor: -5000,
    currency: 'ILS', status: 'succeeded', charge_type: 'refund', paid_at: '2027-01-01T09:00:00Z', external_document_id: null,
    external_document_number: null, invoice_url: null, document_pdf_path: null, document_sent_at: null, document_sent_via: null,
    receipt_link_token: null, document_queue: queue,
  };
}

function seed() {
  return makeFakeSupabase({
    tenants: [{ id: TENANT, name: 'Studio', invoicing_provider: 'ypay' }],
    people: [],
    payments: [refundPayment([unsureRow])],
    document_queue: [{ ...unsureRow }],
    audit_log: [],
  });
}

const press = (fake: ReturnType<typeof seed>, found: boolean) => handleStudioReceiptAction(
  fake.client as never,
  { tenantId: TENANT, actorId: 'admin-1' },
  PaymentReceiptRequestSchema.parse({ action: 'resolve_unsure', payment_id: REFUND, found }) as never,
);

describe('an unclear refund document', () => {
  it('shows the "did you find it?" check on the refund, in refund words', () => {
    const box = receiptBox(refundPayment([unsureRow]) as never, { invoicingProvider: 'ypay', clientEmail: null });
    expect(box).toEqual({ state: 'unsure', refund: true });
    expect(en.finance.receipt_box.refund_unsure).toMatch(/credit document/);
    expect(he.finance.receipt_box.refund_unsure).toMatch(/מסמך הזיכוי/);
    expect(en.finance.receipt_box.refund_made_in_provider).toBeTruthy();
    expect(he.finance.receipt_box.refund_made_in_provider).toBeTruthy();
    // Only there: it doesn't join the "Needs a receipt" list.
    expect(paymentsNeedingReceipt([refundPayment([unsureRow])] as never, 'ypay')).toEqual([]);
  });

  it('a refund with nothing unclear still shows nothing, and a receipt is unchanged', () => {
    expect(receiptBox(refundPayment([]) as never, { invoicingProvider: 'ypay', clientEmail: null })).toEqual({ state: 'hidden' });
    expect(receiptBox(refundPayment([{ ...unsureRow, status: 'pending' }]) as never, { invoicingProvider: 'ypay', clientEmail: null }))
      .toEqual({ state: 'hidden' });
    const sale = { ...refundPayment([{ ...unsureRow, document_kind: 'sale' }]), charge_type: 'initial', total_amount_minor: 5000 };
    expect(receiptBox(sale as never, { invoicingProvider: 'ypay', clientEmail: null })).toEqual({ state: 'unsure' });
  });

  it('"It\'s in the service": kept as found there, never made again', async () => {
    const fake = seed();
    const r = await press(fake, true);
    expect(r).toMatchObject({ ok: true });
    const row = fake.db.tables.document_queue[0];
    expect(row).toMatchObject({ status: 'not_issued' });
    expect(receiptBox(refundPayment([row]) as never, { invoicingProvider: 'ypay', clientEmail: null }))
      .toEqual({ state: 'made_in_provider', refund: true });
  });

  it('"It\'s not there, try again": the queue makes it once, from now', async () => {
    const fake = seed();
    expect(await press(fake, false)).toMatchObject({ ok: true });
    expect(fake.db.tables.document_queue).toHaveLength(1);
    expect(fake.db.tables.document_queue[0]).toMatchObject({ status: 'pending', attempts: 0, document_kind: 'refund' });
  });

  it('a second press finds nothing unclear and changes nothing', async () => {
    const fake = seed();
    await press(fake, false);
    // The refund now reads as waiting in the queue, not unclear.
    fake.db.tables.payments[0].document_queue = [fake.db.tables.document_queue[0]];
    expect(await press(fake, true)).toMatchObject({ ok: false, reason: 'not_unsure' });
    expect(fake.db.tables.document_queue[0]).toMatchObject({ status: 'pending' });
  });
});
