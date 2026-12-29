/**
 * Bug (29 Dec 2026): "it got comments with jumble in it we gotta remove it". A receipt said the
 * sheet's shorthand and our payment id. It says what was paid for and the day the money came in, in
 * the receipt's language, on every invoicing service, for every kind of business.
 * Run: pnpm -C apps/web test receipt-comment.test.ts
 */
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { RECEIPT_COMMENT_MAX, RECEIPT_COMMENT_PARTS, paymentCommentFacts, receiptComment, receiptCommentFor, receiptCommentParts, sheetKindOf, sheetPayOf, typedWhatFor } from '@shared/receiptComment';
import { makeFakeSupabase } from '../test/fakeSupabase';
import { buildCanonicalDocumentInput } from '../../../../supabase/functions/_shared/invoicing/build-canonical-input.ts';
import { buildYpayDocumentPayload } from '../../../../supabase/functions/_shared/payments/ypay/document.ts';
import { buildTakbullDocument } from '../../../../supabase/functions/_shared/invoicing/providers/takbull.ts';

const PAYMENT = '0aa66e9d-4a1c-4c0e-8b51-3f1f4f5c0d11';

describe('the words', () => {
  // Owner, 29 Dec 2026: "take text from the shoot itself - shoot date and shoot title - and blank if not sure".
  it.each([
    ['en', { offeringName: 'Family Session', label: 'Balance', shootDate: '2026-07-12' }, 'Family Session, 12 July 2026'],
    ['he', { offeringName: 'צילומי משפחה', shootDate: '2026-07-12' }, 'צילומי משפחה, 12.7.2026'],
    ['en', { title: 'Cohen family in the park', offeringName: 'Family Session', shootDate: '2026-07-12' }, 'Cohen family in the park, 12 July 2026'],
    ['en', { sheetKind: 'Bat Mitzvah' }, 'Bat Mitzvah'],
    ['en', { typed: 'Album' }, 'Album'],
    ['en', { label: 'Deposit' }, ''],
    ['en', { typed: 'Deposit' }, ''],
    ['en', {}, ''],
    ['he', {}, ''],
  ] as const)('%s %o', (language, facts, expected) => {
    expect(receiptComment({ ...facts, paidOn: '2026-07-03' }, null, language)).toBe(expected);
  });

  it('the shoot’s day is the day in Israel, whatever the hour', () => {
    expect(receiptComment({ offeringName: 'Family Session', shootDate: '2026-07-11T22:30:00Z', paidOn: null }, null, 'en')).toBe('Family Session, 12 July 2026');
  });

  it('the details the studio chose, in a fixed order; one a payment doesn’t have is left out', () => {
    const facts = { title: 'Family Session', label: 'Deposit', shootDate: '2026-07-12', location: 'Tel Aviv', quoteNotes: 'Includes 30 edited photos', paidOn: '2026-07-03' };
    expect(receiptComment(facts, ['paid_on', 'location', 'title'], 'en')).toBe('Family Session, Tel Aviv, received 3 July 2026');
    expect(receiptComment(facts, [...RECEIPT_COMMENT_PARTS], 'he')).toBe('Family Session, Deposit, 12.7.2026, Tel Aviv, Includes 30 edited photos, התקבל בתאריך 3.7.2026');
    expect(receiptComment({ ...facts, location: null }, ['location', 'shoot_date'], 'en')).toBe('12 July 2026');
    expect(receiptComment(facts, [], 'en')).toBe('');
    expect(receiptComment(facts, ['nonsense', 'title'], 'en')).toBe('Family Session');
    expect(receiptCommentParts(null)).toEqual(['title', 'shoot_date']);
  });

  it('from a payment: the accepted quote’s title, date and notes for the client; when it is booked wins', () => {
    const quotes = [
      { title: 'Old draft', shoot_date: '2026-06-01', notes: 'x', status: 'declined', created_at: '2026-06-20' },
      { title: 'Cohen family', shoot_date: '2026-07-10', notes: 'Includes 30 photos', status: 'accepted', created_at: '2026-06-01' },
    ];
    const facts = paymentCommentFacts({ quotes, location: 'Haifa', paid_at: '2026-07-03', offeringName: 'Family Session' }, 'en');
    expect(facts).toMatchObject({ title: 'Cohen family', shootDate: '2026-07-10', quoteNotes: 'Includes 30 photos', location: 'Haifa' });
    expect(paymentCommentFacts({ quotes, shootStartsAt: '2026-07-12T09:00:00Z' }, 'en').shootDate).toBe('2026-07-12T09:00:00Z');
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
    for (const plain of ['payment', 'Payment  (from Dana Marlow)', 'printed invoice', '']) expect(pay(plain)).toBeNull();
    expect(sheetPayOf([{ label: 'Community', value: 'deposit' }])).toBeNull();
    // A name beside a known word stays out of the comment.
    const facts = { sheetKind: 'Family', sheetPay: pay('deposit (from Dana Marlow)'), paidOn: null };
    expect(receiptComment(facts, null, 'en')).toBe('Family');
  });
});

describe('on the document, for every service', () => {
  const canonical = (payment: Record<string, unknown>, tenant: Record<string, unknown> = {}, tables: Record<string, Array<Record<string, unknown>>> = {}, down?: string) => {
    const { client } = makeFakeSupabase({
      tenants: [{ id: 't1', country: 'US', language_default: 'en', skin: 'photographer', labels: {}, payment_flow: 'project', client_booking: false, teaches_classes: false, ...tenant }],
      people: [{ id: 'c1', tenant_id: 't1', name: 'Dana', email: 'dana@example.com' }],
      payments: [{
        id: PAYMENT, tenant_id: 't1', person_id: 'c1', billing_account_id: null, engagement_id: null, offering_id: null, job_payment_request_id: null,
        paid_for_period: null, provider: 'manual', provider_payment_ref: null, payment_method: 'bit', payer_reference: null, total_amount_minor: 45000,
        currency: 'ILS', paid_at: '2026-07-12T12:00:00Z', description: null, document_name: null, document_send_after_issue: false, ...payment,
      }],
      offerings: [], engagements: [], job_payment_requests: [], imported_income: [], quotes: [], job_details: [], ...tables,
    });
    if (down) {
      const from = (client as unknown as { from: (table: string) => unknown }).from;
      const broken: Record<string, unknown> = {};
      for (const m of ['select', 'eq', 'limit']) broken[m] = () => broken;
      const answer = { data: null, error: new Error('connection lost') };
      broken.maybeSingle = async () => answer;
      broken.then = (done: (v: unknown) => unknown) => Promise.resolve(answer).then(done);
      Object.assign(client, { from: (table: string) => (table === down ? broken : from.call(client, table)) });
    }
    return buildCanonicalDocumentInput(client as never, { paymentId: PAYMENT, documentKind: 'sale' });
  };

  it('an imported payment: the kind of work from the sheet, never its shorthand', async () => {
    const input = await canonical(
      { provider_payment_ref: 'manual_import_r1', description: 'Marlow F' },
      {},
      { imported_income: [{ id: 'r1', tenant_id: 't1', payment_id: PAYMENT, extra: [{ label: 'Type of Job', value: 'Family' }] }] },
    );
    expect(input.description).toBe('Family');
  });

  it.each(['engagements', 'quotes', 'job_details', 'offerings', 'job_payment_requests'])('when %s can’t be read, it is tried again, never made without its comment', async (table) => {
    const tables = {
      offerings: [{ id: 'o1', tenant_id: 't1', name: 'Family Session' }],
      engagements: [{ id: 'e1', tenant_id: 't1', offering_id: 'o1', booked_starts_at: null }],
    };
    await expect(canonical({ engagement_id: 'e1', billing_account_id: null }, {}, tables, table)).rejects.toMatchObject({ retryable: true });
  });

  it('a project payment: its quote’s title and the day it is booked; a monthly one: the class', async () => {
    const tables = {
      offerings: [{ id: 'o1', tenant_id: 't1', name: 'Family Session' }],
      engagements: [{ id: 'e1', tenant_id: 't1', offering_id: 'o1', booked_starts_at: '2026-07-20T08:00:00Z' }],
      job_payment_requests: [{ id: 'q1', tenant_id: 't1', payment_id: PAYMENT, label: 'Balance', engagement_id: 'e1' }],
      quotes: [{ id: 'qq', tenant_id: 't1', engagement_id: 'e1', title: 'Cohen family', shoot_date: '2026-07-19', notes: 'For you', status: 'accepted', created_at: '2026-06-01' }],
      job_details: [{ engagement_id: 'e1', tenant_id: 't1', location: 'Haifa', notes: 'Studio only: parking code 1234' }],
    };
    expect((await canonical({ engagement_id: 'e1', description: 'Balance — manual bit' }, {}, tables)).description).toBe('Cohen family, 20 July 2026');
    const every = await canonical({ engagement_id: 'e1' }, { receipt_comment_parts: ['title', 'payment_name', 'shoot_date', 'location', 'quote_notes', 'paid_on'] }, tables);
    expect(every.description).toBe('Cohen family, Balance, 20 July 2026, Haifa, For you, received 12 July 2026');
    // The project's own Notes are the studio's: never on a receipt.
    expect(every.description).not.toContain('parking');
    expect((await canonical({ offering_id: 'o1', paid_for_period: '2026-06' }, {}, { offerings: tables.offerings })).description).toBe('Family Session');
  });

  it('what the studio wrote in the comment box is what the receipt says, word for word', async () => {
    expect((await canonical({ document_comment: 'Family photos in the park' })).description).toBe('Family photos in the park');
    // Also on a Hebrew receipt: what was typed is never touched.
    expect(await canonical({ document_comment: 'Family photos in the park' }, { country: 'IL' })).toMatchObject({ language: 'he', description: 'Family photos in the park' });
  });

  it('in Israel every receipt is in Hebrew, whatever the studio works in; elsewhere in English', async () => {
    const tables = {
      offerings: [{ id: 'o1', tenant_id: 't1', name: 'Family Session' }],
      engagements: [{ id: 'e1', tenant_id: 't1', offering_id: 'o1', booked_starts_at: '2026-07-20T08:00:00Z' }],
    };
    for (const language_default of ['en', 'he']) {
      expect(await canonical({ engagement_id: 'e1' }, { country: 'IL', language_default }, tables)).toMatchObject({ language: 'he', description: 'Family Session, 20.7.2026' });
    }
    expect(await canonical({ engagement_id: 'e1' }, { country: 'US', language_default: 'he' }, tables)).toMatchObject({ language: 'en', description: 'Family Session, 20 July 2026' });
  });

  it('"Other": what the studio typed; nothing known: blank, and the service’s line says “Payment”', async () => {
    expect((await canonical({ description: 'Album' })).description).toBe('Album');
    expect((await canonical({ description: 'Manual bit payment' }, { language_default: 'he' })).description).toBe('');
  });

  it('YPay and Takbull get the comment and no code of ours, for every way of paying', async () => {
    const input = await canonical({ description: 'Album' });
    for (const paymentMethod of ['cash', 'bank_transfer', 'bit', 'paypal'] as const) {
      const shared = { paymentMethod, totalAmountMinor: 45000, currency: 'ILS', language: 'en' as const, payerReference: null };
      const ypay = buildYpayDocumentPayload({ ...shared, docType: 108, paidAt: input.paidAt, contact: { name: 'Dana', email: 'dana@example.com' }, lineName: 'Payment', lineDescription: input.description });
      const takbull = buildTakbullDocument({ ...shared, documentKind: 'sale', saleDocumentType: 400, paidAt: input.paidAt ?? null, customer: { name: 'Dana' }, lineDescription: input.description! });
      expect(ypay.details).toBe('Album');
      expect(takbull.invoiceItems[0].description).toBe('Album');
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
