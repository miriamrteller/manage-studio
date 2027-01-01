/**
 * An unclear refund document (credit document) shows the receipt's "did you find it?" check, in the
 * same place on the refund, in refund words (coordinator, 1 Jan 2027). Found: it's in the service.
 * Not there: the queue makes it once. It is never made again by itself.
 * Run: pnpm -C apps/web test refund-document-unsure-card.test.ts
 */
import { describe, expect, it } from 'vitest';
import { makeFakeSupabase } from '../test/fakeSupabase';
import { isRefundDocumentCheck, receiptBox } from '@shared/paymentReceipt';
import { isFoundInProvider, paymentDocumentStatus, RECEIPT_FOUND_IN_PROVIDER } from '@shared/paymentDocuments';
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

  it('two presses at once: the row changes once and one note is saved', async () => {
    const fake = seed();
    const [a, b] = await Promise.all([press(fake, true), press(fake, true)]);
    expect([a, b].filter((r) => r.ok)).toHaveLength(1);
    expect([a, b].find((r) => !r.ok)).toMatchObject({ reason: 'not_unsure' });
    expect(fake.db.tables.audit_log.filter((x) => x.action === 'receipt_unsure_resolved')).toHaveLength(1);
  });

  it('refuses an answer that is not yes or no', () => {
    expect(PaymentReceiptRequestSchema.safeParse({ action: 'resolve_unsure', payment_id: REFUND, found: 'yes' }).success).toBe(false);
  });

  it('a failed save is not taken as done: it throws and saves no note', async () => {
    const fake = seed();
    const realFrom = fake.client.from;
    (fake.client as { from: unknown }).from = (table: string) => {
      const q = realFrom(table) as { update: (f: unknown) => unknown };
      if (table === 'document_queue') {
        const failing = { eq: () => failing, select: () => failing,
          then: (ok: (v: unknown) => unknown) => ok({ data: null, error: { message: 'save failed' } }) };
        q.update = () => failing;
      }
      return q;
    };
    await expect(press(fake, true)).rejects.toMatchObject({ message: 'save failed' });
    expect(fake.db.tables.audit_log).toHaveLength(0);
  });
});

describe('a document the studio found in their invoicing service (sales and refunds, one rule)', () => {
  const found = { ...unsureRow, status: 'not_issued', last_error: RECEIPT_FOUND_IN_PROVIDER };

  it('is never called "not issued": the payments log and accountant export say it was made there', () => {
    expect(isFoundInProvider(found)).toBe(true);
    expect(isFoundInProvider({ ...found, last_error: null })).toBe(false);
    expect(paymentDocumentStatus(refundPayment([found]) as never, { invoicing_provider: 'ypay' }))
      .toEqual({ issued: false, reason: 'made_in_provider' });
    const sale = { ...refundPayment([{ ...found, document_kind: 'sale' }]), charge_type: 'initial', total_amount_minor: 5000 };
    expect(paymentDocumentStatus(sale as never, { invoicing_provider: 'ypay' })).toEqual({ issued: false, reason: 'made_in_provider' });
    expect(en.finance.accountant_export.no_document.made_in_provider).toBeTruthy();
    expect(he.finance.accountant_export.no_document.made_in_provider).toBeTruthy();
  });

  it('the "Not issued" card leaves out found rows, by the same rule', async () => {
    const { readFileSync } = await import('node:fs');
    const { resolve } = await import('node:path');
    const card = readFileSync(resolve(__dirname, '../features/finance-admin/components/DocumentsNotIssuedCard.tsx'), 'utf8');
    expect(card).toMatch(/last_error\.neq\.\$\{RECEIPT_FOUND_IN_PROVIDER\}/);
    expect(card).not.toMatch(/\.in\('status', \['not_issued', 'dead'\]\)/);
  });

  it('a refund whose credit document was made stays in the receipt lists; only the check is kept off them', () => {
    const made = { ...refundPayment([]), external_document_id: 'D1', external_document_number: '17' };
    expect(isRefundDocumentCheck(receiptBox(made as never, { invoicingProvider: 'ypay', clientEmail: null }))).toBe(false);
    expect(isRefundDocumentCheck(receiptBox(refundPayment([unsureRow]) as never, { invoicingProvider: 'ypay', clientEmail: null }))).toBe(true);
    expect(isRefundDocumentCheck(receiptBox(refundPayment([found]) as never, { invoicingProvider: 'ypay', clientEmail: null }))).toBe(true);
  });
});
