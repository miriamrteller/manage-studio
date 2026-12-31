/**
 * The business status now switches the document type by itself (owner, 31 Dec 2026), so a document
 * must not take its type from the status at the moment it is issued (PR 1313 review):
 *  - a refund credits the document that was actually issued for the payment it refunds;
 *  - a document waiting in the queue, and every retry of it, keeps the type it was given when queued.
 */
import { describe, expect, it } from 'vitest';
import { makeFakeSupabase } from '../test/fakeSupabase';
import { enqueueDocument, fixedDocumentKind } from '../../../../supabase/functions/_shared/enqueue-document';
import { TakbullInvoicingProvider } from '../../../../supabase/functions/_shared/invoicing/providers/takbull';
import type { CanonicalDocumentInput } from '../../../../supabase/functions/_shared/invoicing/types';
import { MockTakbullApi } from '../../../../supabase/functions/_shared/payments/takbull/mock';

const TENANT = '00000000-0000-4000-8000-0000000000aa';
const SALE = '00000000-0000-4000-8000-0000000000f1';
const REFUND = '00000000-0000-4000-8000-0000000000f2';

describe('the document fixed when queued', () => {
  const murshe = { invoicing_provider: 'takbull', takbull_document_type: 320 };
  const patur = { invoicing_provider: 'takbull', takbull_document_type: 400 };

  it('a refund credits what was issued: a receipt after patur -> murshe, a tax invoice-receipt after murshe -> patur', () => {
    expect(fixedDocumentKind({ documentKind: 'refund', tenant: murshe, originalIssuedKind: 'receipt' })).toBe('receipt');
    expect(fixedDocumentKind({ documentKind: 'refund', tenant: patur, originalIssuedKind: 'tax_invoice_receipt' })).toBe('tax_invoice_receipt');
  });

  it('an original with no recorded kind: its own queue row, then what its card charge asked for', () => {
    expect(fixedDocumentKind({ documentKind: 'refund', tenant: murshe, originalIssuedKind: null, originalQueuedKind: 'receipt' })).toBe('receipt');
    expect(fixedDocumentKind({ documentKind: 'refund', tenant: murshe, originalIssuedKind: 'credit_note', originalAskedKind: 'receipt' })).toBe('receipt');
  });

  it('nothing known about the original: no guess (the refund is not issued from OpalSwift)', () => {
    expect(fixedDocumentKind({ documentKind: 'refund', tenant: murshe, originalIssuedKind: null })).toBeNull();
  });

  it('a sale reuses an earlier queue row, then the charge-time kind, then the current type', () => {
    expect(fixedDocumentKind({ documentKind: 'sale', tenant: murshe, earlierQueuedKind: 'receipt' })).toBe('receipt');
    expect(fixedDocumentKind({ documentKind: 'sale', tenant: murshe, askedKind: 'receipt' })).toBe('receipt');
    expect(fixedDocumentKind({ documentKind: 'sale', tenant: murshe })).toBe('tax_invoice_receipt');
    expect(fixedDocumentKind({ documentKind: 'sale', tenant: { invoicing_provider: 'grow' } })).toBeNull();
  });
});

function seed(tenant: Record<string, unknown>, originalKind: string | null, queue: Record<string, unknown>[] = []) {
  return makeFakeSupabase({
    tenants: [{ id: TENANT, ...tenant }],
    payments: [
      { id: SALE, tenant_id: TENANT, provider: 'manual', receipt_later: false, refunds_payment_id: null, issued_document_kind: originalKind, sale_document_kind: null },
      { id: REFUND, tenant_id: TENANT, provider: 'manual', receipt_later: false, refunds_payment_id: SALE, issued_document_kind: null, sale_document_kind: null },
    ],
    document_queue: queue,
  });
}

describe('queueing a document', () => {
  it('stores the type on the queue row: a refund of a receipt after becoming an osek murshe', async () => {
    const { db, client } = seed({ invoicing_provider: 'takbull', takbull_document_type: 320 }, 'receipt');
    expect(await enqueueDocument(client as never, { tenantId: TENANT, paymentId: REFUND, documentKind: 'refund' }))
      .toMatchObject({ queued: true });
    expect(db.tables.document_queue[0]).toMatchObject({ document_kind: 'refund', sale_document_kind: 'receipt' });
  });

  it('a sale stores the current type, so a status change before it is issued changes nothing', async () => {
    const { db, client } = seed({ invoicing_provider: 'takbull', takbull_document_type: 400 }, null);
    await enqueueDocument(client as never, { tenantId: TENANT, paymentId: SALE, documentKind: 'sale' });
    expect(db.tables.document_queue[0]).toMatchObject({ sale_document_kind: 'receipt' });
  });

  it('Green Invoice: a refund of a receipt gets no credit invoice, even after becoming an osek murshe', async () => {
    const { db, client } = seed({ invoicing_provider: 'green_invoice', green_invoice_document_type: 320 }, 'receipt');
    expect(await enqueueDocument(client as never, { tenantId: TENANT, paymentId: REFUND, documentKind: 'refund' }))
      .toMatchObject({ queued: false, notIssued: true });
    expect(db.tables.document_queue[0]).toMatchObject({ status: 'not_issued' });
  });

  it('Green Invoice: a refund of a tax invoice-receipt still gets its credit invoice after going back to osek patur', async () => {
    const { db, client } = seed({ invoicing_provider: 'green_invoice', green_invoice_document_type: 400 }, 'tax_invoice_receipt');
    expect(await enqueueDocument(client as never, { tenantId: TENANT, paymentId: REFUND, documentKind: 'refund' }))
      .toMatchObject({ queued: true });
    expect(db.tables.document_queue[0]).toMatchObject({ status: 'pending', sale_document_kind: 'tax_invoice_receipt' });
  });

  it("a refund of a payment whose kind wasn't recorded uses the original's queue row", async () => {
    const { db, client } = seed({ invoicing_provider: 'takbull', takbull_document_type: 320 }, null, [
      { id: 'q-old', tenant_id: TENANT, payment_id: SALE, document_kind: 'sale', status: 'succeeded', sale_document_kind: 'receipt' },
    ]);
    await enqueueDocument(client as never, { tenantId: TENANT, paymentId: REFUND, documentKind: 'refund' });
    expect(db.tables.document_queue.find((q) => q.payment_id === REFUND)).toMatchObject({ status: 'pending', sale_document_kind: 'receipt' });
  });

  it.each(['pending', 'processing'])("an original whose document is still %s: the credit queues behind it with its kind", async (status) => {
    const { db, client } = seed({ invoicing_provider: 'takbull', takbull_document_type: 320 }, null, [
      { id: 'q-sale', tenant_id: TENANT, payment_id: SALE, document_kind: 'sale', status, sale_document_kind: 'receipt', created_at: '2026-12-01T00:00:00Z' },
    ]);
    expect(await enqueueDocument(client as never, { tenantId: TENANT, paymentId: REFUND, documentKind: 'refund' }))
      .toMatchObject({ queued: true });
    expect(db.tables.document_queue.find((q) => q.payment_id === REFUND)).toMatchObject({ status: 'pending', sale_document_kind: 'receipt' });
  });

  it("an original whose only queue row died was never issued: the refund isn't guessed from it", async () => {
    const { db, client } = seed({ invoicing_provider: 'takbull', takbull_document_type: 320 }, null, [
      { id: 'q-dead', tenant_id: TENANT, payment_id: SALE, document_kind: 'sale', status: 'dead', sale_document_kind: 'receipt', created_at: '2026-12-01T00:00:00Z' },
    ]);
    const r = await enqueueDocument(client as never, { tenantId: TENANT, paymentId: REFUND, documentKind: 'refund' });
    expect(r).toEqual({ queued: false, notIssued: true, reason: 'refund_original_unknown' });
    expect(db.tables.document_queue.find((q) => q.payment_id === REFUND)).toMatchObject({ status: 'not_issued' });
  });

  it('a refund with nothing known about the original is not issued, never guessed', async () => {
    const { db, client } = seed({ invoicing_provider: 'takbull', takbull_document_type: 320 }, null);
    expect(await enqueueDocument(client as never, { tenantId: TENANT, paymentId: REFUND, documentKind: 'refund' }))
      .toMatchObject({ queued: false, notIssued: true });
    expect(db.tables.document_queue[0]).toMatchObject({ status: 'not_issued' });
  });

  it('Make receipt again after a dead row keeps the first kind, though the status changed', async () => {
    const { db, client } = seed({ invoicing_provider: 'takbull', takbull_document_type: 320 }, null, [
      { id: 'q-dead', tenant_id: TENANT, payment_id: SALE, document_kind: 'sale', status: 'dead', sale_document_kind: 'receipt' },
    ]);
    db.tables.document_queue[0].status = 'dead';
    await enqueueDocument(client as never, { tenantId: TENANT, paymentId: SALE, documentKind: 'sale' });
    const fresh = db.tables.document_queue.filter((q) => q.id !== 'q-dead');
    expect(fresh).toHaveLength(1);
    expect(fresh[0]).toMatchObject({ status: 'pending', sale_document_kind: 'receipt' });
  });

  it('a card payment queued later uses what its charge asked for', async () => {
    const { db, client } = seed({ invoicing_provider: 'green_invoice', green_invoice_document_type: 320 }, null);
    db.tables.payments[0].sale_document_kind = 'receipt';
    await enqueueDocument(client as never, { tenantId: TENANT, paymentId: SALE, documentKind: 'sale' });
    expect(db.tables.document_queue[0]).toMatchObject({ sale_document_kind: 'receipt' });
  });

  it('queueing the same document twice makes one row', async () => {
    const { db, client } = seed({ invoicing_provider: 'green_invoice', green_invoice_document_type: 320 }, 'receipt');
    await enqueueDocument(client as never, { tenantId: TENANT, paymentId: REFUND, documentKind: 'refund' });
    await enqueueDocument(client as never, { tenantId: TENANT, paymentId: REFUND, documentKind: 'refund' });
    expect(db.tables.document_queue).toHaveLength(1);
  });

  it('a failed read of the studio stops, never queues on a guess', async () => {
    const { client } = seed({ invoicing_provider: 'takbull' }, null);
    const failing = {
      ...client,
      from: (table: string) => table === 'tenants'
        ? { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: { message: 'down' } }) }) }) }
        : client.from(table),
    };
    await expect(enqueueDocument(failing as never, { tenantId: TENANT, paymentId: SALE, documentKind: 'sale' })).rejects.toBeTruthy();
  });
});

function input(over: Partial<CanonicalDocumentInput>): CanonicalDocumentInput {
  return {
    tenantId: TENANT, paymentId: REFUND, documentKind: 'refund', language: 'en', currency: 'ILS',
    pretaxAmountMinor: 0, vatAmountMinor: 0, totalAmountMinor: -10000, vatRate: 0,
    payer: { name: 'Client', email: 'client@x.test' }, paymentMethod: 'cash', paidAt: '2026-12-31T09:00:00Z', description: null,
    ...over,
  };
}

describe('Takbull issues the fixed type, not the current one', () => {
  it('a refund of a receipt is a refund receipt (401), though the studio now issues tax invoice-receipts', async () => {
    const { client } = makeFakeSupabase({ tenants: [{ id: TENANT, takbull_document_type: 320 }] });
    const api = new MockTakbullApi();
    await new TakbullInvoicingProvider(async () => api).issueDocument(client as never, input({ saleDocumentKind: 'receipt' }));
    expect(api.documents[0]).toMatchObject({ documentType: 401, isNegativeDocument: true });
  });

  it('a refund of a tax invoice-receipt is a credit tax invoice (330), though the studio now issues receipts', async () => {
    const { client } = makeFakeSupabase({ tenants: [{ id: TENANT, takbull_document_type: 400 }] });
    const api = new MockTakbullApi();
    await new TakbullInvoicingProvider(async () => api).issueDocument(client as never, input({ saleDocumentKind: 'tax_invoice_receipt' }));
    expect(api.documents[0]).toMatchObject({ documentType: 330 });
  });

  it('a retried sale keeps its type', async () => {
    const { client } = makeFakeSupabase({ tenants: [{ id: TENANT, takbull_document_type: 320 }] });
    const api = new MockTakbullApi();
    await new TakbullInvoicingProvider(async () => api)
      .issueDocument(client as never, input({ documentKind: 'sale', totalAmountMinor: 10000, saleDocumentKind: 'receipt' }));
    expect(api.documents[0]).toMatchObject({ documentType: 400 });
  });
});
