/**
 * Bug (29 Dec 2026): "it got comments with jumble in it we gotta remove it". A receipt said the
 * sheet's shorthand and our payment id. It says what was paid for and the day the money came in, in
 * the receipt's language, on every invoicing service, for every kind of business.
 * Run: pnpm -C apps/web test receipt-comment.test.ts
 */
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { RECEIPT_COMMENT_MAX, receiptComment, receiptCommentFor, receiptWorkOf, sheetKindOf, sheetPayOf, typedWhatFor } from '@shared/receiptComment';
import { resolveStudioWords } from '@shared/config/studio-words';
import { makeFakeSupabase } from '../test/fakeSupabase';
import { buildCanonicalDocumentInput } from '../../../../supabase/functions/_shared/invoicing/build-canonical-input.ts';
import { buildYpayDocumentPayload } from '../../../../supabase/functions/_shared/payments/ypay/document.ts';
import { buildTakbullDocument } from '../../../../supabase/functions/_shared/invoicing/providers/takbull.ts';

const PAYMENT = '0aa66e9d-4a1c-4c0e-8b51-3f1f4f5c0d11';
const words = (skin: string) => resolveStudioWords({}, skin);

describe('the words', () => {
  const photographer = { words: words('photographer'), work: 'project' as const };
  it.each([
    ['en', { offeringName: 'Family Session', label: 'Balance' }, 'Balance for Family Session, received 12 July 2026'],
    ['he', { offeringName: 'צילומי משפחה' }, 'תשלום עבור צילומי משפחה, התקבל בתאריך 12.7.2026'],
    ['en', { sheetKind: 'Bat Mitzvah' }, 'Payment for a shoot (Bat Mitzvah), received 12 July 2026'],
    ['he', { sheetKind: 'Bat Mitzvah' }, 'תשלום עבור צילום (Bat Mitzvah), התקבל בתאריך 12.7.2026'],
    ['en', { label: 'Deposit' }, 'Deposit for a shoot, received 12 July 2026'],
    ['he', { label: 'מקדמה', offeringName: 'צילומי משפחה' }, 'מקדמה עבור צילומי משפחה, התקבלה בתאריך 12.7.2026'],
    ['en', { sheetKind: 'Family', sheetPay: { part: 'deposit', thing: null } }, 'Deposit for a shoot (Family), received 12 July 2026'],
    ['en', { sheetKind: 'Bar Mitzvah', sheetPay: { part: 'payment', thing: 'album' } }, 'Payment for an album (Bar Mitzvah), received 12 July 2026'],
    ['he', { sheetKind: 'משפחה', sheetPay: { part: 'payment', thing: 'editing' } }, 'תשלום עבור עריכה (משפחה), התקבל בתאריך 12.7.2026'],
    ['en', { sheetKind: 'Coaching' }, 'Payment for coaching, received 12 July 2026'],
    ['en', {}, 'Payment for a shoot, received 12 July 2026'],
    ['he', {}, 'תשלום עבור צילום, התקבל בתאריך 12.7.2026'],
  ] as const)('%s %o', (language, facts, expected) => {
    expect(receiptComment({ ...facts, paidOn: '2026-07-12' }, photographer, language)).toBe(expected);
    // The day in Israel, whatever the hour.
    expect(receiptComment({ ...facts, paidOn: '2026-07-11T22:30:00Z' }, photographer, language)).toBe(expected);
  });

  it.each([
    ['beautician', { projects: false, appointments: true, classes: false }, 'an appointment', 'תור'],
    ['dance', { projects: false, appointments: false, classes: true }, 'classes', 'שיעורים'],
    ['generic', { projects: true, appointments: true, classes: false }, 'a project', 'פרויקט'],
  ])('%s: its own word, never a photographer’s', (skin, modes, en, he) => {
    const studio = { words: words(skin), work: receiptWorkOf(modes) };
    expect(receiptComment({ paidOn: null }, studio, 'en')).toBe(`Payment for ${en}`);
    expect(receiptComment({ paidOn: null }, studio, 'he')).toContain(he);
  });

  it('never longer than the database keeps, and the date always stays', () => {
    const text = receiptCommentFor('x'.repeat(500), '2026-07-12', 'en');
    expect(text.length).toBeLessThanOrEqual(RECEIPT_COMMENT_MAX);
    expect(text).toMatch(/received 12 July 2026$/);
  });

  it('what OpalSwift writes on a payment for itself, and codes, are never words for a client', () => {
    expect(typedWhatFor('Balance — manual bank_transfer')).toBe('Balance');
    expect(typedWhatFor('Balance — manual cash (part)')).toBe('Balance');
    for (const own of ['Manual cash payment', 'Rest of 2026-11, cash', `initial payment ${PAYMENT}`, '', null]) expect(typedWhatFor(own)).toBeNull();
    expect(typedWhatFor(' Album ')).toBe('Album');
  });

  it('reads what the work was only from a column headed so', () => {
    expect(sheetKindOf([{ label: 'Community', value: 'x' }, { label: 'Type of Job', value: 'Family' }])).toBe('Family');
    expect(sheetKindOf([{ label: 'סוג צילום', value: 'משפחה' }])).toBe('משפחה');
    expect(sheetKindOf([{ label: 'Type', value: 'deposit' }])).toBeNull();
    expect(sheetKindOf(null)).toBeNull();
  });

  it('takes only known words from the sheet’s "Type" column, never the rest of what is written there', () => {
    const pay = (value: string, label = 'Type') => sheetPayOf([{ label: 'Type of Job', value: 'Family' }, { label, value }]);
    expect(pay('deposit')).toEqual({ part: 'deposit', thing: null });
    expect(pay('album payment')).toEqual({ part: 'payment', thing: 'album' });
    expect(pay('Editing')).toEqual({ part: 'payment', thing: 'editing' });
    expect(pay('transportation')).toEqual({ part: 'payment', thing: 'travel' });
    expect(pay('מקדמה לאלבום', 'סוג תשלום')).toEqual({ part: 'deposit', thing: null });
    expect(pay('מקדמה', 'סוג')).toEqual({ part: 'deposit', thing: null });
    for (const plain of ['payment', 'Payment  (from daughter Dana Marlow)', 'printed invoice', '']) expect(pay(plain)).toBeNull();
    expect(sheetPayOf([{ label: 'Community', value: 'deposit' }])).toBeNull();
    // A name beside a known word stays out of the comment.
    const facts = { sheetKind: 'Family', sheetPay: pay('deposit (from Dana Marlow)'), paidOn: null };
    expect(receiptComment(facts, photographer, 'en')).toBe('Deposit for a shoot (Family)');
  });
});

describe('on the document, for every service', () => {
  const canonical = (payment: Record<string, unknown>, tenant: Record<string, unknown> = {}, tables: Record<string, Array<Record<string, unknown>>> = {}) => {
    const { client } = makeFakeSupabase({
      tenants: [{ id: 't1', language_default: 'en', skin: 'photographer', labels: {}, payment_flow: 'project', client_booking: false, teaches_classes: false, ...tenant }],
      people: [{ id: 'c1', tenant_id: 't1', name: 'Dana', email: 'dana@example.com' }],
      payments: [{
        id: PAYMENT, tenant_id: 't1', person_id: 'c1', billing_account_id: null, engagement_id: null, offering_id: null, job_payment_request_id: null,
        paid_for_period: null, provider: 'manual', provider_payment_ref: null, payment_method: 'bit', payer_reference: null, total_amount_minor: 45000,
        currency: 'ILS', paid_at: '2026-07-12T12:00:00Z', description: null, document_name: null, document_send_after_issue: false, ...payment,
      }],
      offerings: [], engagements: [], job_payment_requests: [], imported_income: [], ...tables,
    });
    return buildCanonicalDocumentInput(client as never, { paymentId: PAYMENT, documentKind: 'sale' });
  };

  it('an imported payment: the kind of work from the sheet, never its shorthand', async () => {
    const input = await canonical(
      { provider_payment_ref: 'manual_import_r1', description: 'Marlow F' },
      {},
      { imported_income: [{ id: 'r1', tenant_id: 't1', payment_id: PAYMENT, extra: [{ label: 'Type of Job', value: 'Family' }] }] },
    );
    expect(input.description).toBe('Payment for a shoot (Family), received 12 July 2026');
  });

  it('a project payment: the package and which payment it was; a monthly one: the class and month', async () => {
    const tables = { offerings: [{ id: 'o1', tenant_id: 't1', name: 'Family Session' }], engagements: [{ id: 'e1', tenant_id: 't1', offering_id: 'o1' }], job_payment_requests: [{ id: 'q1', tenant_id: 't1', payment_id: PAYMENT, label: 'Balance' }] };
    expect((await canonical({ engagement_id: 'e1', description: 'Balance — manual bit' }, {}, tables)).description).toBe('Balance for Family Session, received 12 July 2026');
    expect((await canonical({ offering_id: 'o1', paid_for_period: '2026-06' }, {}, { offerings: tables.offerings })).description).toBe('Payment for Family Session: June 2026, received 12 July 2026');
  });

  it('what the studio wrote in the comment box is what the receipt says, word for word', async () => {
    expect((await canonical({ document_comment: 'Family photos in the park' })).description).toBe('Family photos in the park');
  });

  it('"Other": what the studio typed; nothing typed: the studio’s own word, in Hebrew too', async () => {
    expect((await canonical({ description: 'Album' })).description).toBe('Payment for Album, received 12 July 2026');
    expect((await canonical({ description: 'Manual bit payment' }, { language_default: 'he' })).description).toBe('תשלום עבור צילום, התקבל בתאריך 12.7.2026');
  });

  it('YPay and Takbull get the comment and no code of ours, for every way of paying', async () => {
    const input = await canonical({ description: 'Album' });
    for (const paymentMethod of ['cash', 'bank_transfer', 'bit', 'paypal'] as const) {
      const shared = { paymentMethod, totalAmountMinor: 45000, currency: 'ILS', language: 'en' as const, payerReference: null };
      const ypay = buildYpayDocumentPayload({ ...shared, docType: 108, paidAt: input.paidAt, contact: { name: 'Dana', email: 'dana@example.com' }, lineName: 'Payment', lineDescription: input.description });
      const takbull = buildTakbullDocument({ ...shared, documentKind: 'sale', saleDocumentType: 400, paidAt: input.paidAt ?? null, customer: { name: 'Dana' }, lineDescription: input.description! });
      expect(ypay.details).toBe('Payment for Album, received 12 July 2026');
      expect(takbull.invoiceItems[0].description).toBe('Payment for Album, received 12 July 2026');
      for (const doc of [ypay, takbull]) expect(JSON.stringify(doc)).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}/i);
    }
  });

  it('no invoicing service writes our payment id on a document', () => {
    const dir = resolve(__dirname, '../../../../supabase/functions/_shared');
    const files = [
      ...readdirSync(resolve(dir, 'invoicing/providers')).filter((f) => f.endsWith('.ts') && f !== 'mock.ts').map((f) => `invoicing/providers/${f}`),
      'payments/ypay/document.ts',
    ];
    const uses = files.flatMap((f) => readFileSync(resolve(dir, f), 'utf8').split('\n').filter((l) => /input\.paymentId/.test(l) && !/mockDocument/.test(l)).map((l) => `${f}: ${l.trim()}`));
    expect(uses).toEqual([]);
  });
});
