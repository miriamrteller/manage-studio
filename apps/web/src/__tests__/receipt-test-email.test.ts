/**
 * "Test email with an old receipt" in Finance › Receipt settings (owner, 29 Dec 2026: "it should
 * clearly say what it is doing ... 'test email with old receipt'"). The email goes only to the
 * admin who pressed it, says it is a test, and only reads: no receipt is made, nothing goes to a
 * client, and the old receipt, its payment and its "sent" mark stay as they are. With no receipt
 * yet it uses sample details and says "No real receipt". English and Hebrew.
 * Run: pnpm -C apps/web test receipt-test-email.test.ts
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { makeFakeSupabase } from '../test/fakeSupabase';

const sendHtmlEmail = vi.fn(async (..._args: unknown[]) => ({ id: 'msg-1' }));
vi.mock('../../../../supabase/functions/_shared/email-client.ts', () => ({
  sendHtmlEmail: (...args: unknown[]) => sendHtmlEmail(...args),
}));

import { sendReceiptTestEmail } from '../../../../supabase/functions/_shared/payments/receipt-test-email.ts';
import { PaymentReceiptRequestSchema } from '../../../../supabase/functions/_shared/payments/payment-receipt.ts';

const TENANT = '00000000-0000-0000-0000-0000000000aa';
const ADMIN = 'owner@example.com';
const CLIENT = 'client@example.com';

function seed(language: 'en' | 'he', payments: Array<Record<string, unknown>>) {
  return makeFakeSupabase({
    tenants: [{
      id: TENANT, name: 'Studio', subdomain: 'studio', contact_email: 'studio@example.com', from_email: null,
      from_email_verified_at: null, language_default: language, currency: 'ILS', vat_type: 1, invoicing_provider: 'ypay',
    }],
    people: [{ id: 'person-1', tenant_id: TENANT, name: 'Dana', email: CLIENT }],
    payments,
    document_queue: [],
    audit_log: [],
  });
}

const oldReceipt = (extra: Record<string, unknown> = {}) => ({
  id: 'p1', tenant_id: TENANT, person_id: 'person-1', provider: 'manual', payment_method: 'cash', total_amount_minor: 45000,
  currency: 'ILS', status: 'succeeded', charge_type: 'initial', paid_at: '2026-12-20T08:00:00Z', external_document_id: 'D1',
  external_document_number: '1042', issued_document_kind: 'receipt', invoice_url: 'https://x.test/1042',
  document_sent_at: '2026-12-20T09:00:00Z', document_sent_via: 'email', ...extra,
});

beforeEach(() => {
  process.env.PLATFORM_EMAIL_DOMAIN = 'opalswift.test';
  process.env.APP_ROOT_DOMAIN = 'opalswift.test';
  sendHtmlEmail.mockClear();
});

const sent = () => sendHtmlEmail.mock.calls.map((c) => c[0] as { to: string; subject: string; html: string });

describe('Test email with an old receipt', () => {
  it('goes only to the admin, with the newest receipt and its real link, says it is a test, and changes nothing', async () => {
    const older = oldReceipt({ id: 'p0', paid_at: '2026-11-01T08:00:00Z', external_document_number: '1001', invoice_url: 'https://x.test/1001' });
    const fake = seed('en', [older, oldReceipt()]);
    const before = structuredClone(fake.db.tables.payments);

    const result = await sendReceiptTestEmail(fake.client as never, { tenantId: TENANT, to: ADMIN });

    expect(result).toEqual({ ok: true, to: ADMIN, old_receipt: '1042' });
    expect(sent().map((e) => e.to)).toEqual([ADMIN]);
    const [email] = sent();
    expect(email.subject).toMatch(/^Test: /);
    expect(email.html).toContain('This is a test email with an old receipt (number 1042)');
    expect(email.html).toContain('Nothing was sent to your client, and no new receipt was made.');
    expect(email.html).toContain('https://x.test/1042');
    // The email itself as clients get it: in Israel, in Hebrew; the note about the test in the studio's language.
    expect(email.subject).toContain('קבלה 1042');
    expect(email.html).toContain('Dana');
    // Read only: the payments are as they were, nothing queued, one audit row for the daily limit.
    expect(fake.db.tables.payments).toEqual(before);
    expect(fake.db.tables.document_queue).toEqual([]);
    expect(fake.db.tables.audit_log.map((r) => r.action)).toEqual(['receipt_test_email']);
  });

  it('no receipt yet: sample details, and it says "No real receipt"', async () => {
    const fake = seed('en', [oldReceipt({ external_document_id: null, external_document_number: null })]);
    const result = await sendReceiptTestEmail(fake.client as never, { tenantId: TENANT, to: ADMIN });
    expect(result).toEqual({ ok: true, to: ADMIN, old_receipt: null });
    expect(sent()[0].html).toContain('No real receipt.');
    expect(sent()[0].html).not.toContain('Dana');
  });

  it('Hebrew', async () => {
    const fake = seed('he', [oldReceipt()]);
    await sendReceiptTestEmail(fake.client as never, { tenantId: TENANT, to: ADMIN });
    expect(sent()[0].subject).toMatch(/^בדיקה: /);
    expect(sent()[0].html).toContain('זה מייל בדיקה עם קבלה ישנה (מספר 1042)');
  });

  it('at most 20 a day, and never without the admin’s own address', async () => {
    const fake = seed('en', [oldReceipt()]);
    fake.db.tables.audit_log = Array.from({ length: 20 }, () => ({ tenant_id: TENANT, action: 'receipt_test_email', created_at: new Date().toISOString() }));
    expect(await sendReceiptTestEmail(fake.client as never, { tenantId: TENANT, to: ADMIN })).toEqual({ ok: false, reason: 'daily_limit' });
    expect(await sendReceiptTestEmail(seed('en', []).client as never, { tenantId: TENANT, to: '  ' })).toEqual({ ok: false, reason: 'no_email' });
    expect(sendHtmlEmail).not.toHaveBeenCalled();
  });

  it('lives in admin-resend-document (no new function) and the address is the signed-in admin’s own', () => {
    expect(PaymentReceiptRequestSchema.parse({ action: 'test_email' })).toEqual({ action: 'test_email' });
    const src = readFileSync(resolve(__dirname, '../../../../supabase/functions/admin-resend-document/index.ts'), 'utf8');
    expect(src).toMatch(/sendReceiptTestEmail\(service, \{ tenantId, to: \(profile\.email as string \| null\) \?\? auth\.user\.email \}\)/);
    const lib = readFileSync(resolve(__dirname, '../../../../supabase/functions/_shared/payments/receipt-test-email.ts'), 'utf8');
    expect(lib).not.toMatch(/\.(update|upsert|delete)\(|enqueueDocument|issueDocument|document_queue/);
  });
});
