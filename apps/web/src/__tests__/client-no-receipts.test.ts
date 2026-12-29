/**
 * "No receipts sent, and no sign-in, for this client" (owner, 29 Dec 2026: "I don't want certain clients to
 * get any communication for receipts whether it's an email with the receipt or login to get it").
 * Every way a receipt could reach a ticked client, and every way in to the studio's page.
 * Run: pnpm -C apps/web test client-no-receipts.test.ts
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { makeFakeSupabase } from '../test/fakeSupabase';

const sendHtmlEmail = vi.fn(async (..._args: unknown[]) => ({ id: 'msg-1' }));
vi.mock('../../../../supabase/functions/_shared/email-client.ts', () => ({
  sendHtmlEmail: (...args: unknown[]) => sendHtmlEmail(...args),
}));
const ypayPost = vi.fn(async (..._args: unknown[]) => ({ url: 'https://pay.ypay.test/1' }) as Record<string, unknown>);
vi.mock('../../../../supabase/functions/_shared/payments/ypay/client.ts', async (orig) => ({
  ...(await orig<object>()),
  ypayPost: (...args: unknown[]) => ypayPost(...args),
}));

import { sendPaymentDocumentClientEmail } from '../../../../supabase/functions/_shared/payments/send-payment-document-client-email.ts';
import { sendNoDocumentPaymentConfirmation } from '../../../../supabase/functions/_shared/payments/send-payment-confirmation-email.ts';
import { handleStudioReceiptAction } from '../../../../supabase/functions/_shared/payments/payment-receipt.ts';
import { YpayPaymentProvider } from '../../../../supabase/functions/_shared/payments/providers/ypay.ts';
import { TakbullPaymentProvider } from '../../../../supabase/functions/_shared/payments/providers/takbull.ts';
import { resolveInvoice4uCustomer } from '../../../../supabase/functions/_shared/payments/invoice4u/customer.ts';
import { greenInvoiceEmails } from '../../../../supabase/functions/_shared/invoicing/providers/green-invoice.ts';
import { ensureClientLogin, openClientSignInLink } from '../../../../supabase/functions/_shared/client-login.ts';
import { getsNoReceipts, receiptLanguageChoiceForCharge, receiptLanguageChoiceOf, signInEmailIsOff, signInIsOffFor } from '../../../../supabase/functions/_shared/no-receipts.ts';
import { planGallerySend } from '../../../../supabase/functions/_shared/photo-shop/send-gallery.ts';

const TENANT = '00000000-0000-0000-0000-0000000000aa';
const FUTURE = new Date(Date.now() + 60 * 60 * 1000).toISOString();

function seed(opts: { ticked?: boolean; holderTicked?: boolean; provider?: string; made?: boolean } = {}) {
  const made = opts.made ?? true;
  const fake = makeFakeSupabase({
    tenants: [{
      id: TENANT, name: 'Lumen', subdomain: 'lumen', contact_email: 'studio@example.com', from_email: null, from_email_verified_at: null,
      language_default: 'en', ypay_document_type: 108, vat_type: 1, invoicing_provider: opts.provider ?? 'ypay', separate_logins: false,
    }],
    accounts: [{ id: 'fam', tenant_id: TENANT, person_id: 'parent' }],
    people: [
      { id: 'c1', tenant_id: TENANT, name: 'Dana', email: 'Dana@example.com', account_id: 'fam', no_receipts_or_sign_in: opts.ticked === true },
      { id: 'parent', tenant_id: TENANT, name: 'Parent', email: 'parent@example.com', account_id: 'fam', no_receipts_or_sign_in: opts.holderTicked === true },
    ],
    engagements: [{ id: 'e1', tenant_id: TENANT, person_id: 'c1', offering_id: 'o1', billing_account_id: 'b1' }],
    takbull_orders: [],
    billing_accounts: [{ id: 'b1', person_id: 'c1', account_id: null, business_name: null, business_tax_id: null }],
    payments: [{
      id: 'pay-1', tenant_id: TENANT, person_id: 'c1', provider: 'manual', payment_method: 'cash', status: 'succeeded', charge_type: 'initial',
      total_amount_minor: 45000, currency: 'ILS', paid_at: '2026-12-28T12:00:00Z', external_document_id: made ? 'D1' : null,
      external_document_number: made ? '1042' : null, invoice_url: made ? 'https://x.test/1042' : null, document_pdf_path: null,
      document_send_after_issue: true, document_sent_at: null, document_sent_via: null, receipt_link_token: null, document_queue: [],
    }],
    user_profiles: [
      { id: 'u1', tenant_id: TENANT, email: 'dana@example.com', role: ['student'] },
      { id: 'u2', tenant_id: TENANT, email: 'parent@example.com', role: ['staff'] },
    ],
    payment_provider_token_cache: [{ tenant_id: TENANT, provider: 'ypay', token: 'cached-token', expires_at: FUTURE }],
    client_sign_in_links: [], document_queue: [], audit_log: [], contact_preferences: [],
  });
  const auth = { createUser: vi.fn(), generateLink: vi.fn(), getUserById: vi.fn() };
  Object.assign(fake.client, { auth: { admin: auth } });
  fake.client.rpc = (async () => ({
    data: [{ payment_provider_public_key: 'client-id', payment_provider_secret_key: 'client-secret' }], error: null,
  })) as never;
  return { ...fake, service: fake.client as never, auth };
}
const ids = { tenantId: TENANT, paymentId: 'pay-1' };

beforeEach(() => {
  process.env.PLATFORM_EMAIL_DOMAIN = 'opalswift.test';
  process.env.SUPABASE_URL = 'https://db.test';
  process.env.APP_URL = 'https://app.test';
  sendHtmlEmail.mockClear();
  ypayPost.mockClear();
});

describe('receipt emails', () => {
  it('a ticked client is never emailed a receipt: not on its own, not by a press', async () => {
    const { service, db } = seed({ ticked: true });
    expect(await sendPaymentDocumentClientEmail(service, ids)).toEqual({ sent: false, skipped: 'no_receipts_for_client' });
    expect(await sendPaymentDocumentClientEmail(service, { ...ids, byStudio: true })).toEqual({ sent: false, skipped: 'no_receipts_for_client' });
    expect(sendHtmlEmail).not.toHaveBeenCalled();
    expect(db.tables.payments[0].document_sent_at).toBeNull();
  });

  it('anyone else still is', async () => {
    const { service } = seed();
    expect(await sendPaymentDocumentClientEmail(service, ids)).toMatchObject({ sent: true });
    expect(sendHtmlEmail).toHaveBeenCalledTimes(1);
  });

  it('a child whose parent is ticked: nothing either', async () => {
    const { service } = seed({ holderTicked: true });
    expect(await getsNoReceipts(service, 'c1')).toBe(true);
    expect(await sendPaymentDocumentClientEmail(service, { ...ids, byStudio: true })).toMatchObject({ sent: false });
    expect(sendHtmlEmail).not.toHaveBeenCalled();
  });

  it('a studio with no invoicing: the plain "we got your payment" email isn\'t sent either', async () => {
    const ticked = seed({ ticked: true, provider: 'none', made: false });
    expect(await sendNoDocumentPaymentConfirmation(ticked.service, ids)).toEqual({ sent: false, skipped: 'no_receipts_for_client' });
    expect(sendHtmlEmail).not.toHaveBeenCalled();
    const other = seed({ provider: 'none', made: false });
    expect(await sendNoDocumentPaymentConfirmation(other.service, ids)).toEqual({ sent: true });
  });
});

describe('the receipt box, on the server', () => {
  const ctx = { tenantId: TENANT, actorId: 'admin' };
  it('refuses email and WhatsApp for a ticked client, and makes no receipt link', async () => {
    const { service, db } = seed({ ticked: true });
    for (const action of ['send', 'whatsapp'] as const) {
      expect(await handleStudioReceiptAction(service, ctx, { action, payment_id: 'pay-1' })).toMatchObject({ ok: false, reason: 'no_receipts_for_client' });
    }
    expect(db.tables.payments[0].receipt_link_token).toBeNull();
    expect(sendHtmlEmail).not.toHaveBeenCalled();
  });
  describe('a payment from the old system', () => {
    const old = (send_to_client: boolean | null, made = true) => {
      const s = seed({ made });
      s.db.tables.payments[0].provider_payment_ref = 'manual_import_i1';
      s.db.tables.imported_income = [
        { id: 'i1', tenant_id: TENANT, payment_id: 'pay-1', send_to_client },
        // Another studio's row never decides it.
        { id: 'i2', tenant_id: 'other', payment_id: 'pay-1', send_to_client: true },
      ];
      return s;
    };
    it.each([null, false])('marked "Don\'t send" (%s): not by email, not by WhatsApp, not as it is made', async (mark) => {
      const { service, db } = old(mark);
      for (const action of ['send', 'whatsapp'] as const) {
        expect(await handleStudioReceiptAction(service, ctx, { action, payment_id: 'pay-1' })).toMatchObject({ ok: false, reason: 'marked_not_to_send' });
      }
      expect(await handleStudioReceiptAction(old(mark, false).service, ctx, { action: 'create', payment_id: 'pay-1', then: 'email' })).toMatchObject({ ok: false, reason: 'marked_not_to_send' });
      expect(db.tables.payments[0].receipt_link_token).toBeNull();
      expect(sendHtmlEmail).not.toHaveBeenCalled();
    });
    it('unticked, or recorded here: it goes', async () => {
      expect(await handleStudioReceiptAction(old(true).service, ctx, { action: 'send', payment_id: 'pay-1' })).toMatchObject({ ok: true });
      expect(await handleStudioReceiptAction(seed().service, ctx, { action: 'send', payment_id: 'pay-1' })).toMatchObject({ ok: true });
      expect(sendHtmlEmail).toHaveBeenCalledTimes(2);
    });
    it('when the mark can\'t be read, nothing is sent', async () => {
      const { service } = old(null);
      const from = (service as { from: (t: string) => unknown }).from;
      const chain: Record<string, unknown> = {};
      for (const m of ['select', 'eq', 'limit']) chain[m] = () => chain;
      chain.maybeSingle = async () => ({ data: null, error: new Error('down') });
      const failing = { ...(service as object), from: (t: string) => (t === 'imported_income' ? chain : from.call(service, t)) } as never;
      await expect(handleStudioReceiptAction(failing, ctx, { action: 'send', payment_id: 'pay-1' })).rejects.toThrow('down');
      expect(sendHtmlEmail).not.toHaveBeenCalled();
    });
  });
  it('the receipt language: the parent\'s for a child, else the client\'s own', async () => {
    const { service, db } = seed();
    const [child, parent] = db.tables.people;
    expect(await receiptLanguageChoiceOf(service, 'c1')).toBeNull();
    parent.receipt_language = 'en';
    expect(await receiptLanguageChoiceOf(service, 'c1')).toBe('en');
    // Left on the child from before: the child's page shows the parent's, so that one decides.
    child.receipt_language = 'he';
    expect(await receiptLanguageChoiceOf(service, 'c1')).toBe('en');
    child.account_id = null;
    expect(await receiptLanguageChoiceOf(service, 'c1')).toBe('he');
    expect(await receiptLanguageChoiceOf(service, null)).toBeNull();
  });
  it('a language that can\'t be read never stops a charge', async () => {
    const down = { from: () => { throw new Error('down'); } } as never;
    await expect(receiptLanguageChoiceOf(down, 'c1')).rejects.toThrow('down');
    expect(await receiptLanguageChoiceForCharge(down, 'c1')).toBeNull();
  });
  it('a receipt can still be made for them', async () => {
    const { service, db } = seed({ ticked: true, made: false });
    expect(await handleStudioReceiptAction(service, ctx, { action: 'create', payment_id: 'pay-1', then: 'email' })).toMatchObject({ ok: false, reason: 'no_receipts_for_client' });
    expect(await handleStudioReceiptAction(service, ctx, { action: 'create', payment_id: 'pay-1', then: 'later' })).toMatchObject({ ok: true });
    expect(db.tables.payments[0].document_send_after_issue).toBe(false);
  });
});

describe("payment services' own emails", () => {
  const charge = {
    amountMinor: 5000, currency: 'ILS', idempotencyKey: 'k', lineItem: { name: 'Session' },
    metadata: { tenant_id: TENANT, engagement_id: 'e1', billing_account_id: 'b1', charge_type: 'initial' as const },
  };
  it('YPay is told not to email a ticked client after a card payment, and to email anyone else', async () => {
    for (const ticked of [true, false]) {
      ypayPost.mockClear();
      await new YpayPaymentProvider(seed({ ticked }).service).createCharge(charge);
      const body = ypayPost.mock.calls[0][2] as { mail: boolean; contact: { email: string } };
      expect(body.mail).toBe(!ticked);
      // YPay requires an address; with mail false it sends nothing to it.
      expect(body.contact.email).toBe('Dana@example.com');
    }
  });
  it('Takbull and Invoice4U get no email address for a ticked client: they email the one they get', async () => {
    for (const ticked of [true, false]) {
      const { service } = seed({ ticked });
      const getPaymentPageRedirectUrl = vi.fn(async (_order: unknown) => ({ uniqId: 'u-1' }));
      await new TakbullPaymentProvider(service, async () => ({ getPaymentPageRedirectUrl }) as never).createCharge(charge);
      const order = getPaymentPageRedirectUrl.mock.calls[0][0] as { Customer: { Email?: string } };
      expect(order.Customer.Email).toBe(ticked ? undefined : 'Dana@example.com');
      expect((await resolveInvoice4uCustomer(service, 'b1')).email).toBe(ticked ? null : 'Dana@example.com');
    }
  });
  it('Green Invoice emails the address on a document, so recorded money (the app sends it) and ticked clients have none', () => {
    const payer = { name: 'Dana', email: 'dana@example.com' };
    expect(greenInvoiceEmails({ payer, paymentMethod: 'cash', documentKind: 'sale' })).toEqual([]);
    expect(greenInvoiceEmails({ payer, paymentMethod: 'card', documentKind: 'sale' })).toEqual(['dana@example.com']);
    expect(greenInvoiceEmails({ payer, paymentMethod: 'cash', documentKind: 'refund' })).toEqual(['dana@example.com']);
    expect(greenInvoiceEmails({ payer: { ...payer, noReceipts: true }, paymentMethod: 'card', documentKind: 'sale' })).toEqual([]);
  });
});

describe('signing in', () => {
  it('no login is made or used for a ticked client', async () => {
    const { service, auth } = seed({ ticked: true });
    expect(await ensureClientLogin(service, { tenantId: TENANT, email: 'dana@example.com' })).toEqual({ ok: false, reason: 'sign_in_off' });
    expect(auth.createUser).not.toHaveBeenCalled();
    expect(await ensureClientLogin(seed().service, { tenantId: TENANT, email: 'dana@example.com' })).toMatchObject({ ok: true, userId: 'u1' });
  });

  it('a sign-in link from before the tick opens nothing', async () => {
    const { service, db, auth } = seed({ ticked: true });
    db.tables.client_sign_in_links = [{ id: 'l1', tenant_id: TENANT, user_profile_id: 'u1', expires_at: FUTURE, token_hash: await hash('t'.repeat(43)) }];
    expect(await openClientSignInLink(service, 't'.repeat(43))).toEqual({ ok: false, code: 'sign_in' });
    expect(auth.generateLink).not.toHaveBeenCalled();
  });

  it('the sign-in email is held back for them only, whatever the capitals, and never for the studio\'s own people', async () => {
    const { service } = seed({ ticked: true, holderTicked: true });
    const ask = (email: string, userId: string | null, action = 'magiclink') => signInEmailIsOff(service, { action, tenantId: TENANT, email, userId });
    expect(await ask('DANA@example.com', 'u1')).toBe(true);
    expect(await ask('dana@example.com', null, 'signup')).toBe(true);
    expect(await ask('dana@example.com', 'u1', 'recovery')).toBe(true);
    // u2 is also on the studio's staff.
    expect(await ask('parent@example.com', 'u2')).toBe(false);
    expect(await ask('someone@example.com', 'u3')).toBe(false);
    expect(await signInIsOffFor(service, { tenantId: 'another-studio', email: 'dana@example.com' })).toBe(false);
  });

  it('a photo shop link, which signs the client in, isn\'t emailed to them; a plain gallery link still goes', () => {
    const shoot = { cancelled: false, clientEmail: 'a@b.co', galleryUrl: 'https://g.test/1', shop: null, hasUploads: false, shopFeature: true, signInOff: true };
    expect(planGallerySend(shoot)).toEqual({ send: true, galleryUrl: 'https://g.test/1', withShop: false });
    expect(planGallerySend({ ...shoot, shop: { provider: 'upload' } as never, hasUploads: true })).toEqual({ send: false, reason: 'no_sign_in' });
  });
});

async function hash(value: string): Promise<string> {
  const { inviteTokenHash } = await import('../../../../supabase/functions/_shared/lead-form-invite.ts');
  return inviteTokenHash(value);
}
