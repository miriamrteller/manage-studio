/**
 * "A checkbox for each: email to client or email to self, both for the imported ones and for all
 * payments" (owner, 29 Dec 2026). Who is really emailed, and that nobody else is.
 * Run: pnpm -C apps/web test receipt-email-boxes-server.test.ts
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { makeFakeSupabase } from '../test/fakeSupabase';

const sendHtmlEmail = vi.fn(async (..._args: unknown[]) => ({ id: 'msg-1' }));
vi.mock('../../../../supabase/functions/_shared/email-client.ts', () => ({
  sendHtmlEmail: (...args: unknown[]) => sendHtmlEmail(...args),
}));

import { handleStudioReceiptAction, PaymentReceiptRequestSchema } from '../../../../supabase/functions/_shared/payments/payment-receipt.ts';
import { sendPaymentDocumentAdminEmail } from '../../../../supabase/functions/_shared/payments/send-payment-document-admin-email.ts';
import { sendPaymentDocumentClientEmail } from '../../../../supabase/functions/_shared/payments/send-payment-document-client-email.ts';
import { receiptEmailColumns, rememberReceiptEmails } from '../../../../supabase/functions/_shared/payments/receipt-emails.ts';
import { standalonePaymentRow, StandalonePaymentSchema } from '../../../../supabase/functions/_shared/payments/record-standalone-payment.ts';
import { isImportedPayment } from '@shared/importedReceipts';
import { importedPaymentRow } from '../../../../supabase/functions/_shared/payments/imported-receipt.ts';

const TENANT = '00000000-0000-0000-0000-0000000000aa';
const PAYMENT = '00000000-0000-4000-8000-000000000001';
const CLIENT = 'client@example.com';
const STUDIO = 'owner@example.com';

function seed(payment: Record<string, unknown> = {}, person: Record<string, unknown> = {}) {
  return makeFakeSupabase({
    tenants: [{
      id: TENANT, name: 'Studio', subdomain: 'studio', contact_email: 'studio@example.com', from_email: null,
      from_email_verified_at: null, language_default: 'en', vat_type: 1, invoicing_provider: 'takbull',
      receipt_email_client: true, receipt_email_studio: true,
    }],
    user_profiles: [
      { id: 'u1', tenant_id: TENANT, email: STUDIO, role: ['tenant_admin'], is_platform_support: false },
      { id: 'u2', tenant_id: TENANT, email: 'support@example.com', role: ['tenant_admin'], is_platform_support: true },
      { id: 'u3', tenant_id: TENANT, email: CLIENT, role: ['parent'], is_platform_support: false },
    ],
    people: [{ id: 'person-1', tenant_id: TENANT, name: 'Dana', email: CLIENT, no_receipts_or_sign_in: false, ...person }],
    contact_preferences: [],
    payments: [{
      id: PAYMENT, tenant_id: TENANT, person_id: 'person-1', provider: 'manual', payment_method: 'cash', total_amount_minor: 45000,
      currency: 'ILS', status: 'succeeded', charge_type: 'initial', paid_at: '2026-12-29T08:00:00Z', external_document_id: 'D1',
      external_document_number: '1042', invoice_url: 'https://x.test/1042', document_pdf_path: null, document_sent_at: null,
      document_sent_via: null, document_send_after_issue: true, document_copy_to_studio: true, receipt_link_token: null, document_queue: [], ...payment,
    }],
    document_queue: [],
    audit_log: [],
  });
}

const sentTo = () => sendHtmlEmail.mock.calls.map((c) => (c[0] as { to: string }).to);
const press = (fake: ReturnType<typeof seed>, body: Record<string, unknown>) => {
  const request = PaymentReceiptRequestSchema.parse({ action: 'send', payment_id: PAYMENT, ...body });
  return handleStudioReceiptAction(fake.client as never, { tenantId: TENANT, actorId: 'u1' }, request as never);
};
/** What happens by itself once the receipt is made (and again by the missing-documents check). */
const byItself = async (fake: ReturnType<typeof seed>) => {
  await sendPaymentDocumentAdminEmail(fake.client as never, { tenantId: TENANT, paymentId: PAYMENT });
  await sendPaymentDocumentClientEmail(fake.client as never, { tenantId: TENANT, paymentId: PAYMENT });
};

beforeEach(() => {
  process.env.PLATFORM_EMAIL_DOMAIN = 'opalswift.test';
  process.env.APP_ROOT_DOMAIN = 'opalswift.test';
  sendHtmlEmail.mockClear();
});

describe('Send, with the two boxes', () => {
  it.each([
    [{ to_client: true, to_studio: false }, [CLIENT]],
    [{ to_client: false, to_studio: true }, [STUDIO]],
    [{ to_client: true, to_studio: true }, [CLIENT, STUDIO]],
    // A page opened before the boxes: the client, as it was.
    [{}, [CLIENT]],
  ])('%o goes to %o and nobody else', async (boxes, expected) => {
    const fake = seed();
    expect(await press(fake, boxes)).toMatchObject({ ok: true });
    expect(sentTo()).toEqual(expected);
    // "Sent" on the receipt means it went to the client.
    expect(Boolean(fake.db.tables.payments[0].document_sent_at)).toBe(expected.includes(CLIENT));
  });

  it('neither box: nothing is sent', async () => {
    expect(await press(seed(), { to_client: false, to_studio: false })).toMatchObject({ ok: false });
    expect(sentTo()).toEqual([]);
  });

  it('only to me works for a client with no email, and for one who gets no receipts', async () => {
    expect(await press(seed({}, { email: null }), { to_client: false, to_studio: true })).toMatchObject({ ok: true, copy_to: [STUDIO] });
    const ticked = seed({}, { no_receipts_or_sign_in: true });
    expect(await press(ticked, { to_client: false, to_studio: true })).toMatchObject({ ok: true });
    expect(sentTo()).toEqual([STUDIO, STUDIO]);
    expect(await press(ticked, { to_client: true, to_studio: true })).toMatchObject({ ok: false, reason: 'no_receipts_for_client' });
    expect(sentTo()).toEqual([STUDIO, STUDIO]);
  });

  it('Email to me can be pressed again after the first copy went', async () => {
    const fake = seed();
    await press(fake, { to_client: false, to_studio: true });
    await press(fake, { to_client: false, to_studio: true });
    expect(sentTo()).toEqual([STUDIO, STUDIO]);
  });

  it('the client’s went and the copy did not: it says so', async () => {
    const fake = seed();
    fake.db.tables.user_profiles = [];
    expect(await press(fake, { to_client: true, to_studio: true })).toMatchObject({ ok: true, sent_to: CLIENT, copy_failed: true });
    // Also when the copy breaks on the way: the client's email went, so it is never an error to press again.
    delete process.env.APP_ROOT_DOMAIN;
    delete process.env.APP_URL;
    expect(await press(seed(), { to_client: true, to_studio: true })).toMatchObject({ ok: true, sent_to: CLIENT, copy_failed: true });
  });
});

// Bug (29 Dec 2026): receipts made with "Make receipt" (nothing sent to the client) weren't emailed to
// the studio either. The studio gets its copy of every receipt, whichever way it was made, once.
describe('a recorded payment, once its receipt is made', () => {
  it.each([
    [{}, [STUDIO, CLIENT]],
    [{ email_client: true, email_studio: true }, [STUDIO, CLIENT]],
    [{ email_client: false, email_studio: true }, [STUDIO]],
    // email_studio came only from pages opened before the fix: the studio's copy always goes.
    [{ email_client: true, email_studio: false }, [STUDIO, CLIENT]],
    [{ email_client: false }, [STUDIO]],
    [{ email_client: true, client_cannot_get_it: true }, [STUDIO]],
  ])('boxes %o: emailed to %o', async (boxes, expected) => {
    const fake = seed(receiptEmailColumns(boxes));
    await byItself(fake);
    expect(sentTo()).toEqual(expected);
  });

  it('the studio’s copy goes once, also when the missing-documents check looks again', async () => {
    const fake = seed(receiptEmailColumns({ email_client: false }));
    await byItself(fake);
    await byItself(fake);
    expect(sentTo()).toEqual([STUDIO]);
    await press(fake, { to_client: true });
    expect(sentTo()).toEqual([STUDIO, CLIENT]);
  });

  it('Make receipt: the studio gets its copy, the client nothing until Send', async () => {
    const fake = seed({ external_document_id: null, external_document_number: null, invoice_url: null, document_send_after_issue: true, document_copy_to_studio: false });
    expect(await handleStudioReceiptAction(fake.client as never, { tenantId: TENANT, actorId: 'u1' }, PaymentReceiptRequestSchema.parse({ action: 'create', payment_id: PAYMENT }) as never)).toMatchObject({ ok: true });
    const payment = fake.db.tables.payments[0];
    expect(payment).toMatchObject({ document_send_after_issue: false, document_copy_to_studio: true });
    Object.assign(payment, { external_document_id: 'D2', external_document_number: '1043' });
    await byItself(fake);
    expect(sentTo()).toEqual([STUDIO]);
  });

  it('the tick is remembered; a client who can’t be emailed doesn’t change it', async () => {
    const fake = seed();
    const tenant = () => fake.db.tables.tenants[0];
    await rememberReceiptEmails(fake.client as never, TENANT, {});
    expect(tenant()).toMatchObject({ receipt_email_client: true, receipt_email_studio: true });
    await rememberReceiptEmails(fake.client as never, TENANT, { email_client: true, client_cannot_get_it: true });
    expect(tenant()).toMatchObject({ receipt_email_client: true, receipt_email_studio: true });
    await rememberReceiptEmails(fake.client as never, TENANT, { email_client: false, email_studio: false });
    expect(tenant()).toMatchObject({ receipt_email_client: false, receipt_email_studio: true });
  });

  it('a standalone payment is saved with them', () => {
    const body = StandalonePaymentSchema.parse({ person_id: PAYMENT, amount_minor: 100, method: 'cash', email_client: false, email_studio: true });
    const row = standalonePaymentRow({
      tenantId: TENANT, personId: PAYMENT, accountId: null, offering: null, amountMinor: 100, currency: 'ILS', method: 'cash',
      paidAt: '2026-12-29T08:00:00Z', actorUserId: 'u1', ref: 'r', receiptEmails: body,
    });
    expect(row).toMatchObject({ document_send_after_issue: false, document_copy_to_studio: true });
  });

  it('an imported payment’s receipt is made with nothing sent to the client, and the studio gets its copy', () => {
    const row = importedPaymentRow({
      tenantId: TENANT, personId: 'person-1', accountId: null, name: 'Dana', method: 'cash', currency: 'ILS', actorUserId: 'u1',
      row: { id: 'r1', income_date: '2026-03-04', amount_minor: 100, job_name: null } as never,
    });
    expect(row).toMatchObject({ document_send_after_issue: false, document_copy_to_studio: true });
  });

  it('an imported payment’s receipt never reaches the client on its own, only by the studio’s Send', async () => {
    const row = importedPaymentRow({
      tenantId: TENANT, personId: 'person-1', accountId: null, name: 'Dana', method: 'cash', currency: 'ILS', actorUserId: 'u1',
      row: { id: 'r1', income_date: '2026-03-04', amount_minor: 100, job_name: null } as never,
    });
    expect(isImportedPayment(row)).toBe(true);
    const fake = seed(row);
    // As the receipt is made, and every later look by the missing-documents check.
    for (let i = 0; i < 3; i += 1) await byItself(fake);
    expect(sentTo()).toEqual([STUDIO]);
    await press(fake, { to_client: true });
    expect(sentTo()).toEqual([STUDIO, CLIENT]);
    // Sending it doesn't touch what new payments start with.
    expect(fake.db.tables.tenants[0]).toMatchObject({ receipt_email_client: true });
  });

  it('"Email me every receipt" switched off: no copy by itself, not later either when it is on again, and Send still can', async () => {
    const fake = seed(receiptEmailColumns({ email_client: false }));
    fake.db.tables.tenants[0].email_every_receipt = false;
    await byItself(fake);
    fake.db.tables.tenants[0].email_every_receipt = true;
    await byItself(fake);
    expect(sentTo()).toEqual([]);
    await press(fake, { to_client: false, to_studio: true });
    expect(sentTo()).toEqual([STUDIO]);
  });

  it('the comment the form showed is kept on the payment; none leaves the wording it starts with', () => {
    expect(receiptEmailColumns({ receipt_comment: 'Family photos' })).toMatchObject({ document_comment: 'Family photos' });
    expect(receiptEmailColumns({})).not.toHaveProperty('document_comment');
    expect(StandalonePaymentSchema.safeParse({ person_id: PAYMENT, amount_minor: 100, method: 'cash', receipt_comment: 'x'.repeat(201) }).success).toBe(false);
  });

  it('Make receipt keeps the comment as shown, on a recorded payment and on an imported one', async () => {
    const fake = seed({ external_document_id: null, external_document_number: null, invoice_url: null });
    const say = (comment: string) => handleStudioReceiptAction(fake.client as never, { tenantId: TENANT, actorId: 'u1' }, PaymentReceiptRequestSchema.parse({ action: 'comment', payment_id: PAYMENT, comment }) as never);
    expect(await say('Typed first')).toMatchObject({ ok: true });
    expect(fake.db.tables.payments[0].document_comment).toBe('Typed first');
    await say('');
    expect(fake.db.tables.payments[0].document_comment).toBeNull();
    await handleStudioReceiptAction(fake.client as never, { tenantId: TENANT, actorId: 'u1' }, PaymentReceiptRequestSchema.parse({ action: 'create', payment_id: PAYMENT, comment: 'Family photos' }) as never);
    expect(fake.db.tables.payments[0].document_comment).toBe('Family photos');
    // Made: it says what it says.
    Object.assign(fake.db.tables.payments[0], { external_document_id: 'D2', external_document_number: '1043' });
    expect(await say('Too late')).toMatchObject({ ok: false, reason: 'not_possible' });
    expect(fake.db.tables.payments[0].document_comment).toBe('Family photos');
    const input = { tenantId: TENANT, personId: 'person-1', accountId: null, name: 'Dana', method: 'cash' as const, currency: 'ILS', actorUserId: 'u1' };
    const row = { id: 'r1', income_date: '2026-03-04', amount_minor: 100, job_name: null, receipt_comment: 'Saved on the row' } as never;
    expect(importedPaymentRow({ ...input, row, comment: 'As shown' }).document_comment).toBe('As shown');
    expect(importedPaymentRow({ ...input, row }).document_comment).toBe('Saved on the row');
  });

  it('no way of making a receipt switches the studio’s copy off', () => {
    const dir = resolve(__dirname, '../../../../supabase/functions');
    const files = readdirSync(dir, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.ts') && !f.includes('email-dist') && !f.includes('__tests__'));
    const setsIt = files.flatMap((f) => [...readFileSync(resolve(dir, f), 'utf8').matchAll(/document_copy_to_studio:\s*([^,}\n;]+)/g)].map((m) => `${f}: ${m[1].trim()}`));
    expect(setsIt.length).toBeGreaterThan(2);
    // Only the email itself does, when "Email me every receipt" is off.
    expect(setsIt.filter((x) => !/: (true|boolean)$/.test(x))).toEqual(['_shared/payments/send-payment-document-admin-email.ts: false']);
  });

  it('every way a payment is recorded by hand saves the ticks and remembers them', () => {
    const read = (f: string) => readFileSync(resolve(__dirname, '../../../../supabase/functions', f), 'utf8');
    const inserts = (s: string) => [...s.matchAll(/\.from\("payments"\)\s*\.insert\(\{/g)].length;
    const record = read('record-payment/index.ts');
    expect(inserts(record)).toBeGreaterThan(0);
    expect([...record.matchAll(/\.\.\.receiptEmailColumns\(body\)/g)]).toHaveLength(inserts(record));
    expect(record).toContain('receiptEmails: body');
    const job = read('record-job-payment/index.ts');
    // One insert, and one payment saved by record_job_request_part.
    expect([...job.matchAll(/receiptEmailColumns\(body\)/g)]).toHaveLength(inserts(job) + 1);
    for (const source of [record, job]) {
      const confirms = [...source.matchAll(/await confirmToPayer\(/g)].length;
      expect([...source.matchAll(/await rememberReceiptEmails\(/g)]).toHaveLength(confirms);
    }
    expect(read('_shared/payments/record-manual-renewal.ts')).toContain('...receiptEmailColumns(input.receiptEmails ?? {})');
  });
});
