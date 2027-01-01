/**
 * Create a receipt now, send it later (owner, 24 Dec 2026): the receipt box's rule, and the
 * promise that a payment never gets a second receipt (a second press, two runs at once, or the
 * invoicing service not answering in time).
 *
 * Run: pnpm -C apps/web test receipt-send-later.test.ts
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { makeFakeSupabase } from '../test/fakeSupabase';
import { invoicingOutcomeUnknown, receiptBox, RECEIPT_FOUND_IN_PROVIDER, type ReceiptPaymentFacts } from '@shared/paymentReceipt';
import { RELEASES } from '@shared/releases';
import en from '../i18n/en.json';
import he from '../i18n/he.json';

const sendHtmlEmail = vi.fn(async (..._args: unknown[]) => ({ id: 'msg-1' }));
vi.mock('../../../../supabase/functions/_shared/email-client.ts', () => ({
  sendHtmlEmail: (...args: unknown[]) => sendHtmlEmail(...args),
}));
vi.mock('../../../../supabase/functions/_shared/payments/bundled-document-pdf.ts', () => ({
  fetchAndStoreBundledDocumentPdf: vi.fn(async () => ({ pdfPath: null })),
}));
vi.mock('../../../../supabase/functions/_shared/payments/send-payment-document-admin-email.ts', () => ({
  sendPaymentDocumentAdminEmail: vi.fn(async () => ({ sent: true })),
}));

import { processQueueRow } from '../../../../supabase/functions/_shared/invoicing/process-queue-row.ts';
import { sendPaymentDocumentClientEmail } from '../../../../supabase/functions/_shared/payments/send-payment-document-client-email.ts';

const recorded: ReceiptPaymentFacts = {
  status: 'succeeded',
  charge_type: 'initial',
  provider: 'manual',
  payment_method: 'cash',
  external_document_id: null,
  external_document_number: null,
  invoice_url: null,
  document_queue: [],
};

describe('receipt box: what it shows', () => {
  it('a recorded payment with no receipt offers Send receipt (which makes it)', () => {
    expect(receiptBox(recorded, { invoicingProvider: 'ypay', clientEmail: 'a@b.co' })).toEqual({ state: 'can_create', needsEmail: false });
  });

  it('YPay needs the client email first (YPay API v2.1, 7.5); others are not assumed to', () => {
    expect(receiptBox(recorded, { invoicingProvider: 'ypay', clientEmail: null })).toEqual({ state: 'can_create', needsEmail: true });
    expect(receiptBox(recorded, { invoicingProvider: 'takbull', clientEmail: null })).toEqual({ state: 'can_create', needsEmail: false });
  });

  it('while it is being made, and after a timeout, it can not be created again', () => {
    const making = { ...recorded, document_queue: [{ status: 'processing', document_kind: 'sale', created_at: '2026-12-24T10:00:00Z' }] };
    expect(receiptBox(making, { invoicingProvider: 'ypay', clientEmail: 'a@b.co' }).state).toBe('making');
    const unsure = { ...recorded, document_queue: [{ status: 'unsure', document_kind: 'sale', created_at: '2026-12-24T10:00:00Z' }] };
    expect(receiptBox(unsure, { invoicingProvider: 'ypay', clientEmail: 'a@b.co' }).state).toBe('unsure');
  });

  it('once made it only offers sending, never a new receipt', () => {
    const made = { ...recorded, external_document_id: 'D1', external_document_number: '1042', invoice_url: 'https://x.test/1042.pdf', document_sent_at: null, document_sent_via: null };
    expect(receiptBox(made, { invoicingProvider: 'ypay', clientEmail: null })).toEqual({
      state: 'made', number: '1042', url: 'https://x.test/1042.pdf', canOpen: true, sentAt: null, sentVia: null,
    });
  });

  it('studio said it is in the invoicing service: nothing is made again', () => {
    const found = { ...recorded, document_queue: [{ status: 'not_issued', document_kind: 'sale', created_at: '2026-12-24T10:00:00Z', last_error: RECEIPT_FOUND_IN_PROVIDER }] };
    expect(receiptBox(found, { invoicingProvider: 'ypay', clientEmail: 'a@b.co' }).state).toBe('made_in_provider');
  });

  it('a failed earlier try, or the studio saying it was not made, offers Send receipt again', () => {
    for (const status of ['dead', 'dropped']) {
      const p = { ...recorded, document_queue: [{ status, document_kind: 'sale', created_at: '2026-12-24T10:00:00Z' }] };
      expect(receiptBox(p, { invoicingProvider: 'ypay', clientEmail: 'a@b.co' }).state).toBe('can_create');
    }
  });

  it('hidden for card payments, refunds, unpaid money and studios without receipts', () => {
    const ctx = { invoicingProvider: 'ypay', clientEmail: 'a@b.co' };
    expect(receiptBox({ ...recorded, provider: 'ypay', payment_method: 'card' }, ctx).state).toBe('hidden');
    expect(receiptBox({ ...recorded, charge_type: 'refund' }, ctx).state).toBe('hidden');
    expect(receiptBox({ ...recorded, status: 'pending' }, ctx).state).toBe('hidden');
    expect(receiptBox(recorded, { invoicingProvider: 'none', clientEmail: 'a@b.co' }).state).toBe('hidden');
    expect(receiptBox(recorded, { invoicingProvider: 'grow', clientEmail: 'a@b.co' }).state).toBe('hidden');
  });
});

describe('no clear answer from the invoicing service is never retried on its own', () => {
  it('timeouts, gateway timeouts and unreadable successes are unknown; clear refusals are not', () => {
    expect(invoicingOutcomeUnknown({})).toBe(true);
    expect(invoicingOutcomeUnknown({ httpStatus: 504 })).toBe(true);
    expect(invoicingOutcomeUnknown({ httpStatus: 200 })).toBe(true);
    expect(invoicingOutcomeUnknown({ httpStatus: 200, code: 3011 })).toBe(false);
    expect(invoicingOutcomeUnknown({ httpStatus: 400 })).toBe(false);
    expect(invoicingOutcomeUnknown({ httpStatus: 503, code: 12 })).toBe(false);
  });

  // #1443: no invoicing service's own documents say a server error means nothing was made.
  it('#1443: every server error with no error code is unknown, for every invoicing service', () => {
    for (const httpStatus of [500, 502, 503, 504, 599]) expect(invoicingOutcomeUnknown({ httpStatus })).toBe(true);
  });
});

const TENANT = '00000000-0000-0000-0000-0000000000aa';
const PAYMENT = 'pay-1';
const FUTURE = new Date(Date.now() + 60 * 60 * 1000).toISOString();

function seed(payment: Record<string, unknown> = {}) {
  const fake = makeFakeSupabase({
    tenants: [{
      id: TENANT, name: 'Studio', subdomain: 'studio', contact_email: 'studio@example.com', from_email: null,
      from_email_verified_at: null, language_default: 'en', ypay_document_type: 108, vat_type: 1, invoicing_provider: 'ypay',
    }],
    people: [{ id: 'person-1', name: 'Client', email: 'client@example.com' }],
    payments: [{
      id: PAYMENT, tenant_id: TENANT, person_id: 'person-1', billing_account_id: null, engagement_id: null,
      provider: 'manual', provider_payment_ref: 'manual_1', payment_method: 'cash', pretax_amount_minor: 0,
      vat_amount_minor: 0, total_amount_minor: 45000, currency: 'ILS', vat_rate: 0, status: 'succeeded',
      paid_at: '2026-03-12T12:00:00Z', description: null, refunds_payment_id: null, external_document_id: null,
      external_document_number: null, invoice_url: null, document_send_after_issue: true, ...payment,
    }],
    payment_provider_token_cache: [{ tenant_id: TENANT, provider: 'ypay', token: 'cached-token', expires_at: FUTURE }],
    document_queue: [],
    audit_log: [],
  });
  fake.client.rpc = (async () => ({
    data: [{ payment_provider_public_key: 'client-id', payment_provider_secret_key: 'client-secret' }],
    error: null,
  })) as never;
  return fake;
}

function queue(db: ReturnType<typeof seed>['db'], status = 'pending', id = 'q-1') {
  const row = { id, tenant_id: TENANT, payment_id: PAYMENT, document_kind: 'sale', attempts: 0, status, scheduled_for: new Date(0).toISOString() };
  db.tables.document_queue.push({ ...row });
  return row as never;
}

describe('never a second receipt', () => {
  beforeEach(() => {
    process.env.PLATFORM_EMAIL_DOMAIN = 'opalswift.test';
    delete process.env.YPAY_MOCK;
    sendHtmlEmail.mockClear();
    vi.unstubAllGlobals();
  });

  it('YPay timing out leaves the receipt unsure, with no retry scheduled', async () => {
    const { db, client } = seed();
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('The signal has been aborted'); }));

    expect(await processQueueRow(client as never, queue(db))).toBe('unsure');
    expect(db.tables.document_queue[0].status).toBe('unsure');
    expect(db.tables.payments[0].external_document_id).toBeNull();
  });

  it('a row another run already took is never sent to the invoicing service again', async () => {
    const { db, client } = seed();
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    for (const status of ['processing', 'unsure', 'succeeded', 'dropped']) {
      db.tables.document_queue.length = 0;
      expect(await processQueueRow(client as never, queue(db, status))).toBe('taken');
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('the quiet "send it later" link makes it but does not email it; Send receipt emails it, again if asked', async () => {
    process.env.YPAY_MOCK = 'true';
    const { db, client } = seed({ document_send_after_issue: false });

    expect(await processQueueRow(client as never, queue(db))).toBe('succeeded');
    expect(db.tables.payments[0].external_document_id).toBeTruthy();
    expect(sendHtmlEmail).not.toHaveBeenCalled();

    // The missing-documents check and any automatic retry leave it waiting too.
    expect((await sendPaymentDocumentClientEmail(client as never, { tenantId: TENANT, paymentId: PAYMENT })).skipped).toBe('studio_sends_it');
    expect(sendHtmlEmail).not.toHaveBeenCalled();

    const first = await sendPaymentDocumentClientEmail(client as never, { tenantId: TENANT, paymentId: PAYMENT, byStudio: true });
    expect(first).toMatchObject({ sent: true, to: 'client@example.com' });
    expect(db.tables.payments[0].document_sent_via).toBe('email');
    const again = await sendPaymentDocumentClientEmail(client as never, { tenantId: TENANT, paymentId: PAYMENT, byStudio: true });
    expect(again.sent).toBe(true);
    expect(sendHtmlEmail).toHaveBeenCalledTimes(2);
    // Still the one receipt.
    expect(db.tables.audit_log.filter((a) => a.action === 'payment_document_recorded')).toHaveLength(1);
  });
});

describe('release list and words', () => {
  it('is on the release list with EN and HE notes, and every box word exists in both languages', () => {
    expect(RELEASES.some((r) => r.id === 'receipt_send_later')).toBe(true);
    const wn = (l: typeof en) => (l as unknown as { whats_new: { items: Record<string, { title: string; body: string }> } }).whats_new.items.receipt_send_later;
    expect(wn(en).title && wn(en).body && wn(he as never).title && wn(he as never).body).toBeTruthy();
    const keys = (o: unknown, p = ''): string[] =>
      Object.entries(o as Record<string, unknown>).flatMap(([k, v]) => (typeof v === 'object' ? keys(v, `${p}${k}.`) : [`${p}${k}`]));
    expect(keys((he as never as { finance: { receipt_box: unknown } }).finance.receipt_box)).toEqual(
      keys((en as never as { finance: { receipt_box: unknown } }).finance.receipt_box),
    );
  });
});

describe('the receipt box presses (admin-resend-document)', () => {
  beforeEach(() => {
    process.env.PLATFORM_EMAIL_DOMAIN = 'opalswift.test';
    sendHtmlEmail.mockClear();
  });

  async function handler() {
    return (await import('../../../../supabase/functions/_shared/payments/payment-receipt.ts')).handleStudioReceiptAction;
  }
  const ctx = { tenantId: TENANT, actorId: 'admin-1' };

  function seedLinked(payment: Record<string, unknown> = {}, personEmail: string | null = 'client@example.com') {
    const fake = seed(payment);
    fake.db.tables.people[0].tenant_id = TENANT;
    fake.db.tables.people[0].email = personEmail;
    // The fake doesn't join: point the payment at the queue table so the handler sees it.
    fake.db.tables.payments[0].document_queue = fake.db.tables.document_queue;
    return fake;
  }

  it('Send receipt makes one receipt that is emailed as soon as it is made; a second press adds nothing', async () => {
    const act = await handler();
    const { db, client } = seedLinked();

    const first = await act(client as never, ctx, { action: 'create', payment_id: PAYMENT, then: 'email' });
    expect(first.ok).toBe(true);
    expect(db.tables.payments[0].document_send_after_issue).toBe(true);
    expect(db.tables.document_queue.filter((q) => q.status === 'pending')).toHaveLength(1);
    expect(await act(client as never, ctx, { action: 'create', payment_id: PAYMENT, then: 'email' })).toMatchObject({ ok: false, reason: 'not_possible' });
    expect(db.tables.document_queue).toHaveLength(1);
  });

  it('Send receipt by email asks politely for the email on any invoicing service, and saves it on the client', async () => {
    const act = await handler();
    const { db, client } = seedLinked({}, null);
    db.tables.tenants[0].invoicing_provider = 'takbull';

    expect(await act(client as never, ctx, { action: 'create', payment_id: PAYMENT, then: 'email' })).toMatchObject({ ok: false, reason: 'email_needed' });
    expect(db.tables.document_queue).toHaveLength(0);
    // Made to send later (e.g. by WhatsApp), a service that isn't known to need it doesn't ask.
    expect((await act(client as never, ctx, { action: 'create', payment_id: PAYMENT, then: 'later' })).ok).toBe(true);
    expect(db.tables.people[0].email).toBeNull();
  });

  it('the quiet link queues one receipt to send later; a second press adds nothing', async () => {
    const act = await handler();
    const { db, client } = seedLinked();

    const first = await act(client as never, ctx, { action: 'create', payment_id: PAYMENT });
    expect(first.ok).toBe(true);
    expect(db.tables.payments[0].document_send_after_issue).toBe(false);
    expect(db.tables.document_queue.filter((q) => q.status === 'pending')).toHaveLength(1);

    const second = await act(client as never, ctx, { action: 'create', payment_id: PAYMENT });
    expect(second).toMatchObject({ ok: false, reason: 'not_possible' });
    expect(db.tables.document_queue).toHaveLength(1);
  });

  it('on YPay with no client email, it asks politely and saves the typed email on the client', async () => {
    const act = await handler();
    const { db, client } = seedLinked({}, null);

    expect(await act(client as never, ctx, { action: 'create', payment_id: PAYMENT })).toMatchObject({ ok: false, reason: 'email_needed' });
    expect(db.tables.document_queue).toHaveLength(0);

    const ok = await act(client as never, ctx, { action: 'create', payment_id: PAYMENT, email: 'new@example.com' });
    expect(ok.ok).toBe(true);
    expect(db.tables.people[0].email).toBe('new@example.com');
  });

  it('never touches another studio\'s payment', async () => {
    const act = await handler();
    const { client } = seedLinked();
    const other = await act(client as never, { tenantId: 'other-tenant', actorId: 'x' }, { action: 'create', payment_id: PAYMENT });
    expect(other).toMatchObject({ ok: false, reason: 'not_found' });
  });

  it('WhatsApp gives a random key for this receipt and keeps the same one after', async () => {
    const act = await handler();
    const { db, client } = seedLinked({ external_document_id: 'D1', external_document_number: '1042', invoice_url: 'https://x.test/1042.pdf' });

    const a = await act(client as never, ctx, { action: 'whatsapp', payment_id: PAYMENT });
    const b = await act(client as never, ctx, { action: 'whatsapp', payment_id: PAYMENT });
    expect(a.ok && a.token).toMatch(/^[0-9a-f-]{36}$/);
    expect(b.ok && b.token).toBe(a.ok && a.token);
    expect(db.tables.payments[0].document_sent_via).toBe('whatsapp');
  });
});
