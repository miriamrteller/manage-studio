/**
 * Recording a payment and making its receipt are separate (owner, 29 Dec 2026: "needs to be
 * separated"). "Make it later" asks for no receipt, whichever path recorded the payment, sends
 * nobody anything, and raises no "payment without a receipt" alert. Make receipt makes one, once.
 * Run: pnpm -C apps/web test receipt-later-server.test.ts
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { makeFakeSupabase } from '../test/fakeSupabase';
import { enqueueDocument } from '../../../../supabase/functions/_shared/enqueue-document.ts';
import { receiptEmailColumns } from '../../../../supabase/functions/_shared/payments/receipt-emails.ts';
import { handleStudioReceiptAction, PaymentReceiptRequestSchema } from '../../../../supabase/functions/_shared/payments/payment-receipt.ts';

const TENANT = '00000000-0000-0000-0000-0000000000aa';
const PAYMENT = '00000000-0000-4000-8000-000000000001';
const FUNCTIONS = resolve(__dirname, '../../../../supabase/functions');
const source = (path: string) => readFileSync(resolve(FUNCTIONS, path), 'utf8');

function seed(payment: Record<string, unknown> = {}) {
  return makeFakeSupabase({
    tenants: [{ id: TENANT, name: 'Studio', invoicing_provider: 'takbull', receipt_email_client: true, receipt_make_now: false }],
    people: [{ id: 'person-1', tenant_id: TENANT, name: 'Dana', email: 'client@example.com', no_receipts_or_sign_in: false }],
    payments: [{
      id: PAYMENT, tenant_id: TENANT, person_id: 'person-1', provider: 'manual', payment_method: 'cash', total_amount_minor: 45000,
      currency: 'ILS', status: 'succeeded', charge_type: 'initial', paid_at: '2026-12-29T08:00:00Z', external_document_id: null,
      external_document_number: null, invoice_url: null, document_pdf_path: null, document_sent_at: null, document_sent_via: null,
      receipt_link_token: null, document_queue: [], ...payment,
    }],
    document_queue: [],
    audit_log: [],
  });
}

describe('the choice on the payment', () => {
  it('Make it later: no receipt asked for, and the client is not emailed when it is made', () => {
    expect(receiptEmailColumns({ make_receipt: false, email_client: true })).toEqual({
      document_send_after_issue: false,
      document_copy_to_studio: true,
      receipt_later: true,
    });
  });

  it('Make it now, or a page from before the choice: as before', () => {
    expect(receiptEmailColumns({ make_receipt: true })).toMatchObject({ document_send_after_issue: true, receipt_later: false });
    expect(receiptEmailColumns({})).toMatchObject({ document_send_after_issue: true, receipt_later: false });
  });
});

describe('asking for the receipt', () => {
  it('a payment left for later gets nothing queued, from any path', async () => {
    const fake = seed(receiptEmailColumns({ make_receipt: false }));
    expect(await enqueueDocument(fake.client as never, { tenantId: TENANT, paymentId: PAYMENT, documentKind: 'sale' })).toEqual({ queued: false, later: true });
    expect(fake.db.tables.document_queue).toEqual([]);
  });

  // A second press finds that one (the queue's unique row per payment and kind): payment-receipt tests.
  it('Make receipt on it: its receipt is queued', async () => {
    const fake = seed(receiptEmailColumns({ make_receipt: false }));
    const make = () => handleStudioReceiptAction(
      fake.client as never,
      { tenantId: TENANT, actorId: 'u1' },
      PaymentReceiptRequestSchema.parse({ action: 'create', payment_id: PAYMENT }) as never,
    );
    expect(await make()).toMatchObject({ ok: true });
    expect(fake.db.tables.payments[0].receipt_later).toBe(false);
    expect(fake.db.tables.document_queue.filter((q) => q.payment_id === PAYMENT && q.document_kind === 'sale')).toHaveLength(1);
  });
});

describe('every place a payment is recorded by hand follows the choice', () => {
  // Prevention: a new way to record a payment that writes its own columns would make the receipt
  // anyway. The choice lives in one place (receiptEmailColumns) and enqueueDocument obeys it.
  it.each([
    'record-payment/index.ts',
    'record-job-payment/index.ts',
    '_shared/payments/record-standalone-payment.ts',
    '_shared/payments/record-manual-renewal.ts',
  ])('%s writes receiptEmailColumns on the payment', (file) => {
    expect(source(file)).toMatch(/receiptEmailColumns\(/);
  });

  it('enqueueDocument checks receipt_later before queueing', () => {
    expect(source('_shared/enqueue-document.ts')).toMatch(/receipt_later === true/);
  });

  it('the missing-receipt alert leaves out payments left for later', () => {
    expect(source('_shared/payments/check-missing-documents.ts')).toMatch(/\.eq\("receipt_later", false\)/);
  });
});
