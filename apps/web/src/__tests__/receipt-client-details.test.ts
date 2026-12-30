/**
 * Owner, 30 Dec 2026: "we need the business details in for the client's address, phone number, business
 * number ... to go on the receipt", "make sure the phone number is also on the receipt", "not on the
 * comment". What each invoicing service is sent, whichever way a receipt is made.
 * Where they are filled in: receipt-client-details-box.test.tsx. Who may read and save them, and which
 * ones a receipt gets: supabase/tests/client-receipt-details.
 * Run: pnpm -C apps/web test receipt-client-details.test.ts
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { isWholeReceiptDetail, parseClientReceiptDetails, receiptAddressLine, receiptPhone } from '@shared/clientReceiptDetails';
import { makeFakeSupabase } from '../test/fakeSupabase';
import { buildCanonicalDocumentInput } from '../../../../supabase/functions/_shared/invoicing/build-canonical-input.ts';
import { InvoicingProviderError } from '../../../../supabase/functions/_shared/invoicing/types.ts';
import { YpayPaymentProvider } from '../../../../supabase/functions/_shared/payments/providers/ypay.ts';
import { YpayInvoicingProvider } from '../../../../supabase/functions/_shared/invoicing/providers/ypay.ts';
import { TakbullInvoicingProvider } from '../../../../supabase/functions/_shared/invoicing/providers/takbull.ts';
import { resolveYpayCustomer } from '../../../../supabase/functions/_shared/payments/ypay/customer.ts';
import { loadPayer } from '../../../../supabase/functions/_shared/payments/takbull/payer.ts';

const TENANT = '00000000-0000-0000-0000-0000000000aa';
const SAVED = { person_id: 'person-1', name: 'Dana Thornby', address: 'רחוב הדוגמה 1, חיפה', phone: '+972505550123', tax_number: '000000018' };

/** `details`: what the database answers for this client; 'down': it can't be read. */
function studio(details: Record<string, unknown> | 'down', payment: Record<string, unknown> = {}) {
  const asked: unknown[] = [];
  const fake = makeFakeSupabase({
    tenants: [{ id: TENANT, name: 'Lumen & Light', country: 'IL', receipt_language: null, ypay_document_type: 108, takbull_document_type: 400 }],
    people: [{ id: 'person-1', tenant_id: TENANT, name: 'Dana Thornby', email: 'dana@example.com', account_id: null, emergency_contact_phone: '050-555-0999' }],
    billing_accounts: [{ id: 'ba-1', tenant_id: TENANT, person_id: 'person-1', account_id: null, business_name: null, business_tax_id: '123456782' }],
    engagements: [{ id: 'eng-1', tenant_id: TENANT, person_id: 'person-1', offering_id: null, billing_account_id: 'ba-1' }],
    payments: [
      {
        id: 'pay-1', tenant_id: TENANT, person_id: 'person-1', billing_account_id: null, engagement_id: null, payment_method: 'bank_transfer',
        pretax_amount_minor: 0, vat_amount_minor: 0, total_amount_minor: 45000, currency: 'ILS', vat_rate: 0, paid_at: '2026-12-30T09:00:00Z',
        document_comment: 'צילומי משפחה', ...payment,
      },
    ],
    payment_provider_token_cache: [{ tenant_id: TENANT, provider: 'ypay', token: 'cached-token', expires_at: new Date(Date.now() + 3600_000).toISOString() }],
  });
  fake.client.rpc = (async (name: string, args: unknown) => {
    if (name !== 'receipt_details_of') return { data: [{ payment_provider_public_key: 'id', payment_provider_secret_key: 'secret' }], error: null };
    asked.push(args);
    return details === 'down' ? { data: null, error: { message: 'down' } } : { data: details, error: null };
  }) as never;
  return { client: fake.client as never, asked };
}

async function ypayContact(details: Record<string, unknown>, payment?: Record<string, unknown>) {
  const { client } = studio(details, payment);
  const fetchMock = vi.fn(async () => new Response(JSON.stringify({ responseCode: 1, serial_number: '1042', url: 'https://docs.ypay.test/1042.pdf' })));
  vi.stubGlobal('fetch', fetchMock);
  await new YpayInvoicingProvider().issueDocument(client, await buildCanonicalDocumentInput(client, { paymentId: 'pay-1', documentKind: 'sale' }));
  return JSON.parse(String((fetchMock.mock.calls[0] as unknown as [string, { body: string }])[1].body));
}

afterEach(() => vi.unstubAllGlobals());

describe('the line under the client’s name', () => {
  it('address and phone, in the receipt’s language; what is missing is left off', () => {
    expect(receiptAddressLine({ address: ' 1 Example Street, Haifa ', phone: '0505550123' }, 'en')).toBe('1 Example Street, Haifa · Tel. 050-555-0123');
    expect(receiptAddressLine({ address: 'רחוב הדוגמה 1, חיפה', phone: '+972505550123' }, 'he')).toBe('רחוב הדוגמה 1, חיפה · טל׳ 050-555-0123');
    expect(receiptAddressLine({ address: null, phone: '050-555-0123' }, 'en')).toBe('Tel. 050-555-0123');
    expect(receiptAddressLine({ address: '1 Example Street', phone: '' }, 'he')).toBe('1 Example Street');
    expect(receiptAddressLine({ address: ' ', phone: null }, 'he')).toBeNull();
    expect(receiptAddressLine(null, 'en')).toBeNull();
  });

  it('a phone is written as people here write it; one from abroad stays as typed', () => {
    expect(['+972505550123', '972-50-555-0123', '00972505550123', '050 555 0123'].map(receiptPhone)).toEqual(Array(4).fill('050-555-0123'));
    expect(receiptPhone('+97225550123')).toBe('02-555-0123');
    expect(receiptPhone('+44 20 7946 0000')).toBe('+44 20 7946 0000');
  });
});

describe('what can be saved', () => {
  it('a whole phone, a number with a right check digit, any address', () => {
    expect(isWholeReceiptDetail('phone', '050-555-0123')).toBe(true);
    expect(isWholeReceiptDetail('phone', '050')).toBe(false);
    expect(isWholeReceiptDetail('tax_number', '00000-0018')).toBe(true);
    expect(isWholeReceiptDetail('tax_number', '123456789')).toBe(false);
    expect(isWholeReceiptDetail('address', 'Haifa')).toBe(true);
    expect(isWholeReceiptDetail('address', 'a'.repeat(201))).toBe(false);
  });

  it('anything but the database’s own answer is no details', () => {
    expect(parseClientReceiptDetails([{ phone: 'x' }])).toBeNull();
    expect(parseClientReceiptDetails(null)).toBeNull();
    expect(parseClientReceiptDetails({ person_id: 'p', address: '', phone: null })).toEqual({ personId: 'p', name: null, address: null, phone: null, taxNumber: null });
  });
});

describe('YPay', () => {
  it('money recorded by hand: number, address and phone go with the client, never in the comment', async () => {
    const body = await ypayContact(SAVED);
    expect(body.contact).toEqual({
      email: 'dana@example.com',
      name: 'Dana Thornby',
      businessID: '000000018',
      address: 'רחוב הדוגמה 1, חיפה · טל׳ 050-555-0123',
    });
    expect(body.details).toBe('צילומי משפחה');
    expect(JSON.stringify([body.details, body.items])).not.toMatch(/0123|000000018|הדוגמה/);
  });

  it('a payment from the studio’s old system gets them too', async () => {
    const body = await ypayContact(SAVED, { provider_payment_ref: 'imported_income_x', document_name: 'D. Thornby' });
    expect(body.contact).toMatchObject({ name: 'D. Thornby', businessID: '000000018', address: expect.stringContaining('050-555-0123') });
  });

  it('a child’s receipt with the parent’s number has the parent’s name; without a number, the child’s as before', async () => {
    const parents = { ...SAVED, person_id: 'parent-1', name: 'Rena Thornby' };
    expect((await ypayContact(parents)).contact).toMatchObject({ name: 'Rena Thornby', businessID: '000000018' });
    expect((await ypayContact({ ...parents, tax_number: null })).contact).toMatchObject({ name: 'Dana Thornby', address: expect.stringContaining('050-555-0123') });
  });

  it('nothing saved: the receipt is made as before', async () => {
    expect((await ypayContact({ person_id: 'person-1', address: null, phone: null, tax_number: null })).contact).toEqual({
      email: 'dana@example.com',
      name: 'Dana Thornby',
    });
  });

  it('a card payment is never stopped by them: refused by YPay, it is asked once more without', async () => {
    const env = (key: string) => (({ SUPABASE_URL: 'https://db.example.test', APP_URL: 'https://app.example.test' }) as Record<string, string>)[key];
    vi.stubGlobal('Deno', { env: { get: env } });
    const said = vi.spyOn(console, 'error').mockImplementation(() => {});
    const charge = async (answers: Array<Record<string, unknown>>) => {
      const sent: Array<{ chargeIdentifier: string; contact: Record<string, string> }> = [];
      vi.stubGlobal('fetch', vi.fn(async (_url: string, init: { body: string }) => {
        sent.push(JSON.parse(init.body));
        return new Response(JSON.stringify(answers[sent.length - 1]));
      }));
      const result = await new YpayPaymentProvider(studio(SAVED).client)
        .createCharge({
          amountMinor: 45000, currency: 'ILS', lineItem: { name: 'צילומי משפחה' },
          metadata: { tenant_id: TENANT, engagement_id: 'eng-1', billing_account_id: 'ba-1', charge_type: 'initial' },
        } as never)
        .catch((e: { code?: number }) => e);
      return { sent, result };
    };
    const ok = { responseCode: 1, url: 'https://pay.ypay.test/1' };
    const again = await charge([{ responseCode: 5005 }, ok]);
    expect(again.result).toMatchObject({ pageUrl: ok.url });
    expect(again.sent.map((s) => s.contact)).toEqual([
      { email: 'dana@example.com', name: 'Dana Thornby', mobile: '050-555-0123', businessID: '000000018', address: 'רחוב הדוגמה 1, חיפה · טל׳ 050-555-0123' },
      { email: 'dana@example.com', name: 'Dana Thornby', mobile: '050-555-0123' },
    ]);
    // The same charge, so never two.
    expect(again.sent[0].chargeIdentifier).toBe(again.sent[1].chargeIdentifier);
    expect(JSON.stringify(said.mock.calls)).not.toMatch(/000000018|0123|הדוגמה/);
    // Any other no is a no: not asked again.
    const other = await charge([{ responseCode: 4003 }, ok]);
    expect(other.sent).toHaveLength(1);
    expect(other.result).toMatchObject({ code: 4003 });
    said.mockRestore();
  });

  it('a card payment: the same details, and one that can’t read them still goes through', async () => {
    expect(await resolveYpayCustomer(studio(SAVED).client, 'ba-1')).toMatchObject({ address: 'רחוב הדוגמה 1, חיפה', phone: '050-555-0123', businessId: '000000018' });
    const said = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await resolveYpayCustomer(studio('down').client, 'ba-1')).toMatchObject({ address: null, phone: '050-555-0999', businessId: '123456782' });
    expect(said).toHaveBeenCalled();
    said.mockRestore();
  });
});

describe('Takbull', () => {
  it('each detail in its own field, on a recorded payment and on a card payment', async () => {
    const { client } = studio(SAVED);
    const createDocument = vi.fn(async (_request: { customerVM: unknown }) => ({ documentNumber: 7 }));
    await new TakbullInvoicingProvider(async () => ({ createDocument }) as never).issueDocument(
      client,
      await buildCanonicalDocumentInput(client, { paymentId: 'pay-1', documentKind: 'sale' }),
    );
    expect(createDocument.mock.calls[0][0].customerVM).toEqual({
      customerFullName: 'Dana Thornby',
      email: 'dana@example.com',
      identityNumber: '000000018',
      phoneNumber: '050-555-0123',
      address: { address1: 'רחוב הדוגמה 1, חיפה' },
    });
    expect(await loadPayer(client, 'ba-1')).toMatchObject({ address: 'רחוב הדוגמה 1, חיפה', phone: '050-555-0123', identityNumber: '000000018' });
  });
});

describe('a receipt is final', () => {
  it('asks for this studio’s client, and with details that can’t be read it waits and tries again', async () => {
    const { client, asked } = studio(SAVED);
    await buildCanonicalDocumentInput(client, { paymentId: 'pay-1', documentKind: 'sale' });
    expect(asked).toEqual([{ p_tenant_id: TENANT, p_person_id: 'person-1' }]);
    const failed = await buildCanonicalDocumentInput(studio('down').client, { paymentId: 'pay-1', documentKind: 'sale' }).catch((e: unknown) => e);
    expect(failed).toBeInstanceOf(InvoicingProviderError);
    expect((failed as InvoicingProviderError).retryable).toBe(true);
  });
});
