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

  it("an original whose document type isn't known, and a sale, take the studio's current type", () => {
    expect(fixedDocumentKind({ documentKind: 'refund', tenant: murshe, originalIssuedKind: null })).toBe('tax_invoice_receipt');
    expect(fixedDocumentKind({ documentKind: 'refund', tenant: patur, originalIssuedKind: 'credit_note' })).toBe('receipt');
    expect(fixedDocumentKind({ documentKind: 'sale', tenant: murshe, originalIssuedKind: 'receipt' })).toBe('tax_invoice_receipt');
    expect(fixedDocumentKind({ documentKind: 'sale', tenant: { invoicing_provider: 'grow' } })).toBeNull();
  });
});

function seed(tenant: Record<string, unknown>, originalKind: string | null) {
  return makeFakeSupabase({
    tenants: [{ id: TENANT, ...tenant }],
    payments: [
      { id: SALE, tenant_id: TENANT, provider: 'manual', receipt_later: false, refunds_payment_id: null, issued_document_kind: originalKind },
      { id: REFUND, tenant_id: TENANT, provider: 'manual', receipt_later: false, refunds_payment_id: SALE, issued_document_kind: null },
    ],
    document_queue: [],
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
