/**
 * "A checkbox for each: email to client or email to self, both for the imported ones and for all
 * payments" (owner, 29 Dec 2026). Who is really emailed, and that nobody else is.
 * Run: pnpm -C apps/web test receipt-email-boxes-server.test.ts
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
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

describe('a recorded payment, once its receipt is made', () => {
  it.each([
    [{}, [STUDIO, CLIENT]],
    [{ email_client: true, email_studio: true }, [STUDIO, CLIENT]],
    [{ email_client: false, email_studio: true }, [STUDIO]],
    [{ email_client: true, email_studio: false }, [CLIENT]],
    [{ email_client: false, email_studio: false }, []],
    [{ email_client: true, email_studio: false, client_cannot_get_it: true }, []],
  ])('boxes %o: emailed to %o', async (boxes, expected) => {
    const fake = seed(receiptEmailColumns(boxes));
    await byItself(fake);
    expect(sentTo()).toEqual(expected);
  });

  it('the ticks are remembered; a client who can’t be emailed doesn’t change them', async () => {
    const fake = seed();
    const tenant = () => fake.db.tables.tenants[0];
    await rememberReceiptEmails(fake.client as never, TENANT, {});
    expect(tenant()).toMatchObject({ receipt_email_client: true, receipt_email_studio: true });
    await rememberReceiptEmails(fake.client as never, TENANT, { email_client: true, email_studio: false, client_cannot_get_it: true });
    expect(tenant()).toMatchObject({ receipt_email_client: true, receipt_email_studio: false });
    await rememberReceiptEmails(fake.client as never, TENANT, { email_client: false, email_studio: false });
    expect(tenant()).toMatchObject({ receipt_email_client: false, receipt_email_studio: false });
  });

  it('a standalone payment is saved with them', () => {
    const body = StandalonePaymentSchema.parse({ person_id: PAYMENT, amount_minor: 100, method: 'cash', email_client: false, email_studio: true });
    const row = standalonePaymentRow({
      tenantId: TENANT, personId: PAYMENT, accountId: null, offering: null, amountMinor: 100, currency: 'ILS', method: 'cash',
      paidAt: '2026-12-29T08:00:00Z', actorUserId: 'u1', ref: 'r', receiptEmails: body,
    });
    expect(row).toMatchObject({ document_send_after_issue: false, document_copy_to_studio: true });
  });

  it('an imported payment’s receipt is made with nothing sent, to the studio too', () => {
    const row = importedPaymentRow({
      tenantId: TENANT, personId: 'person-1', accountId: null, name: 'Dana', method: 'cash', currency: 'ILS', actorUserId: 'u1', sendAfterIssue: false,
      row: { id: 'r1', income_date: '2026-03-04', amount_minor: 100, job_name: null } as never,
    });
    expect(row).toMatchObject({ document_send_after_issue: false, document_copy_to_studio: false });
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
