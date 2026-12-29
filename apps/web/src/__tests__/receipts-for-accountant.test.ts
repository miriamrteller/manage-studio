/**
 * Receipts for your accountant (owner, 24 and 26 Dec 2026): Takbull's emailed copy of each receipt
 * is saved on its payment, studios open any receipt and download a month or a year in one file.
 * Run: pnpm -C apps/web test receipts-for-accountant.test.ts
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { PaymentLogRow } from '@shared/schemas';
import { parseInboundAddress } from '@shared/emailReplies';
import { receiptBox } from '@shared/paymentReceipt';
import { RELEASES, reachesProvider } from '@shared/releases';
import {
  isReceiptCopySender,
  isReceiptsAddress,
  matchReceiptCopy,
  RECEIPTS_FOR_ACCOUNTANT_RELEASE_ID,
  RECEIPTS_FOR_ACCOUNTANT_YPAY_RELEASE_ID,
  receiptFileName,
  receiptNumberFromFilename,
  receiptsAddress,
} from '@shared/receiptCopies';
import i18n from '@/i18n/i18n';
import { buildAccountantCsv } from '@/features/finance-admin/lib/accountantExport';
import {
  fetchReceiptFile,
  missingFromFile,
  receiptFileNames,
  receiptsMonths,
  receiptsPeriodRange,
  receiptsYears,
  summariseReceipts,
} from '@/features/finance-admin/receipts/receiptsDownload';

const TOKEN = 'abcdefghijklmnopqrstuvwx';
const root = resolve(__dirname, '../../../..');
const read = (p: string) => readFileSync(resolve(root, p), 'utf8');

describe('the private receipts address', () => {
  it('is its own kind of inbound address, with a token that can\'t be guessed', () => {
    expect(parseInboundAddress(receiptsAddress(TOKEN, 'opalswift.com'))).toEqual({ kind: 'receipts', token: TOKEN });
    expect(parseInboundAddress('receipts-short@opalswift.com')).toBeNull();
    expect(parseInboundAddress('receipts-hq@opalswift.com')).toBeNull();
  });

  it('is recognised when Takbull hands it back, in any letter case', () => {
    expect(isReceiptsAddress(`RECEIPTS-${TOKEN.toUpperCase()}@OpalSwift.com`, TOKEN, 'opalswift.com')).toBe(true);
    expect(isReceiptsAddress('studio@example.com', TOKEN, 'opalswift.com')).toBe(false);
    expect(isReceiptsAddress(receiptsAddress(TOKEN, 'opalswift.com'), null, 'opalswift.com')).toBe(false);
  });

  it('only reads mail from Takbull itself', () => {
    expect(isReceiptCopySender('DoNotReply <donotreply@takbull.co.il>')).toBe(true);
    expect(isReceiptCopySender('hello@takbull.co.il')).toBe(true);
    expect(isReceiptCopySender('someone@nottakbull.co.il')).toBe(false);
    expect(isReceiptCopySender('takbull.co.il@evil.com')).toBe(false);
  });
});

describe('the receipt number in the copy', () => {
  it('reads Takbull\'s file name and skips the date', () => {
    expect(receiptNumberFromFilename('Invoice 60001 26/12/2026.pdf')).toBe('60001');
    expect(receiptNumberFromFilename('Invoice 26/12/2026 60002.pdf')).toBe('60002');
    expect(receiptNumberFromFilename('קבלה 00123 01.11.2026.PDF')).toBe('123');
  });
  it('is nothing for a file that isn\'t a PDF or has no number', () => {
    expect(receiptNumberFromFilename('Invoice 60001.png')).toBeNull();
    expect(receiptNumberFromFilename('logo.pdf')).toBeNull();
    expect(receiptNumberFromFilename(null)).toBeNull();
  });
});

describe('which payment a copy belongs to', () => {
  const p = (id: string, number: string | null, path: string | null = null) => ({
    id,
    external_document_number: number,
    document_pdf_path: path,
  });
  it('the one payment with that number', () => {
    expect(matchReceiptCopy('60001', [p('a', '60001')])).toEqual({ kind: 'match', paymentId: 'a' });
    expect(matchReceiptCopy('60001', [p('a', '060001')])).toEqual({ kind: 'match', paymentId: 'a' });
  });
  it('waits when the payment has no number yet, and never guesses between two', () => {
    expect(matchReceiptCopy('60001', [])).toEqual({ kind: 'not_yet' });
    expect(matchReceiptCopy('60001', [p('a', '60001'), p('b', '60001')])).toEqual({ kind: 'ambiguous' });
  });
  it('never replaces a file already there', () => {
    expect(matchReceiptCopy('60001', [p('a', '60001', 'receipts/x.pdf')])).toEqual({ kind: 'already_saved', paymentId: 'a' });
  });
});

describe('Open receipt', () => {
  const made = {
    status: 'succeeded',
    charge_type: 'initial',
    provider: 'takbull',
    payment_method: 'card',
    external_document_id: 'u1',
    external_document_number: '60001',
    invoice_url: null,
  };
  it('opens when we hold the copy, even with no provider link', () => {
    const box = receiptBox({ ...made, document_pdf_path: 'receipts/t/p/60001.pdf' }, { invoicingProvider: 'takbull', clientEmail: null });
    expect(box).toMatchObject({ state: 'made', canOpen: true });
  });
  it('has nothing to open with neither', () => {
    const box = receiptBox(made, { invoicingProvider: 'takbull', clientEmail: null });
    expect(box).toMatchObject({ state: 'made', canOpen: false });
  });
});

describe('the period', () => {
  it('month and year ranges', () => {
    expect(receiptsPeriodRange('month', '2026-11')).toEqual({ from: '2026-11-01', to: '2026-11-30' });
    expect(receiptsPeriodRange('month', '2024-02')).toEqual({ from: '2024-02-01', to: '2024-02-29' });
    expect(receiptsPeriodRange('year', '2026')).toEqual({ from: '2026-01-01', to: '2026-12-31' });
  });
  it('last month comes first (prefilled), across the year', () => {
    expect(receiptsMonths('2026-12-27', 3)).toEqual(['2026-11', '2026-10', '2026-09']);
    expect(receiptsMonths('2027-01-05', 2)).toEqual(['2026-12', '2026-11']);
    expect(receiptsYears('2026-12-27')[0]).toBe('2026');
  });
});

const row = (over: Partial<PaymentLogRow>): PaymentLogRow =>
  ({
    id: 'x',
    pretax_amount_minor: 100,
    vat_amount_minor: 0,
    total_amount_minor: 100,
    currency: 'ILS',
    status: 'succeeded',
    charge_type: 'initial',
    provider: 'takbull',
    created_at: '2026-11-03T10:00:00Z',
    paid_at: '2026-11-03T10:00:00Z',
    ...over,
  }) as PaymentLogRow;

describe('what the download holds', () => {
  it('receipts we hold go in; receipts without a copy are listed only; missing ones are counted', () => {
    const rows = [
      row({ id: 'a', external_document_id: '1', external_document_number: '1042', document_pdf_path: 'r/a.pdf' }),
      row({ id: 'b', external_document_id: '2', external_document_number: '1043', invoice_url: 'https://ypay/doc' }),
      row({ id: 'c', external_document_id: '3', external_document_number: '60000' }),
      row({ id: 'd', provider: 'manual', payment_method: 'cash' }),
    ];
    expect(summariseReceipts(rows, { invoicing_provider: 'takbull' })).toEqual({
      payments: 4,
      inFile: ['a', 'b'],
      noReceiptYet: 1,
      listedOnly: 1,
    });
  });

  it('file names: receipt number - client - what was paid for, never two the same (owner, 29 Dec 2026)', () => {
    const person = { id: '00000000-0000-4000-8000-000000000001', name: 'Maya Cohen' };
    const offering = { id: '00000000-0000-4000-8000-000000000002', name: 'Family shoot' };
    const rows = [
      row({ id: 'a', external_document_number: '1042', person, offering } as Partial<PaymentLogRow>),
      row({ id: 'b', external_document_number: '1042', person, offering } as Partial<PaymentLogRow>),
      row({ id: 'c', external_document_number: '1043', person }),
    ];
    const names = receiptFileNames(rows, 'Receipt');
    expect(names.get('a')).toBe('1042 - Maya Cohen - Family shoot.pdf');
    expect(names.get('b')).toBe('1042 - Maya Cohen - Family shoot (2).pdf');
    // A part that isn't known is left out: no gaps, no guesses.
    expect(names.get('c')).toBe('1043 - Maya Cohen.pdf');
    expect(receiptFileName({ number: null, client: null, item: null, word: 'קבלה' })).toBe('קבלה.pdf');
    // Hebrew kept; characters Windows won't take removed; short enough to unzip.
    expect(receiptFileName({ number: '7', client: 'A/B: C', item: 'שיעור בלט', word: 'Receipt' })).toBe('7 - A B C - שיעור בלט.pdf');
    expect(receiptFileName({ number: '7', client: 'x'.repeat(300), item: null, word: 'Receipt' }).length).toBeLessThanOrEqual(104);
  });
});

describe('a receipt that fails to download is never left out silently (29 Dec 2026)', () => {
  const ok = () => Promise.resolve(new Response(new Uint8Array([37, 80, 68, 70])));
  const fail = () => Promise.reject(new Error('network'));

  it('tries a failed file once more', async () => {
    let calls = 0;
    const flaky = () => (calls++ === 0 ? fail() : ok());
    expect(await fetchReceiptFile('https://x', flaky)).toEqual(new Uint8Array([37, 80, 68, 70]));
    expect(calls).toBe(2);
  });

  it('gives up after the retry, so the caller can name it', async () => {
    let calls = 0;
    const down = () => {
      calls += 1;
      return Promise.resolve(new Response('no', { status: 500 }));
    };
    expect(await fetchReceiptFile('https://x', down)).toBeNull();
    expect(calls).toBe(2);
  });

  it('names the missing receipts, and the list inside the file says which', async () => {
    await i18n.changeLanguage('en');
    const rows = [
      row({ id: 'a', external_document_id: '1', external_document_number: '1042', document_pdf_path: 'r/a.pdf' }),
      row({ id: 'b', external_document_id: '2', external_document_number: '1043', document_pdf_path: 'r/b.pdf' }),
      row({ id: 'd', provider: 'manual', payment_method: 'cash' }),
    ];
    const missing = missingFromFile(rows, ['a', 'b'], new Set(['a']));
    expect(missing.map((r) => r.id)).toEqual(['b']);

    const csv = buildAccountantCsv(rows, {
      tenant: { invoicing_provider: 'ypay' },
      t: i18n.t,
      receiptsFile: { inFile: new Set(['a', 'b']), missing: new Set(['b']) },
    });
    const lines = csv.replace(/^\uFEFF/, '').trim().split(/\r?\n/);
    expect(lines[0]).toContain('Receipt in this file');
    expect(lines[1].endsWith('Yes')).toBe(true);
    expect(lines[2]).toContain('Missing: download again');
    expect(lines[3].endsWith(',')).toBe(true);
    // The screen says it too, with Try again.
    // Shown by the one result box that every receipts download uses.
    const result = read('apps/web/src/features/finance-admin/receipts/useReceiptsZip.tsx');
    expect(result).toMatch(/done\.missing\.length > 0[\s\S]{0,600}k\('try_again'\)/);
    for (const page of ['ReceiptsForAccountant.tsx', 'ReceiptsPage.tsx']) {
      expect(read(`apps/web/src/features/finance-admin/receipts/${page}`)).toContain('<ReceiptsZipResult');
    }
  });

  it('the plain accountant export keeps its columns', async () => {
    const csv = buildAccountantCsv([row({ id: 'a' })], { tenant: null, t: i18n.t });
    expect(csv).not.toContain('Receipt in this file');
  });
});

describe('guards', () => {
  it('is on the release list, waiting for proof on HQ', () => {
    expect(RELEASES.find((r) => r.id === RECEIPTS_FOR_ACCOUNTANT_RELEASE_ID)).toMatchObject({ awaitingProof: true });
  });

  it('YPay studios have it now, without waiting for the Takbull proof; Takbull studios still wait', () => {
    const ypay = RELEASES.find((r) => r.id === RECEIPTS_FOR_ACCOUNTANT_YPAY_RELEASE_ID)!;
    expect(ypay).toBeDefined();
    expect(ypay.awaitingProof).toBeFalsy();
    expect(reachesProvider(ypay, 'ypay')).toBe(true);
    expect(reachesProvider(ypay, 'takbull')).toBe(false);
    expect(read('apps/web/src/features/finance-admin/receipts/ReceiptsForAccountant.tsx')).toContain(
      'released(RECEIPTS_FOR_ACCOUNTANT_YPAY_RELEASE_ID)',
    );
  });

  it('a copy is only ever matched inside the studio its private address belongs to', () => {
    const src = read('supabase/functions/_shared/payments/receipt-copy.ts');
    // The tenant comes from the token; every payment lookup and update is scoped to it.
    expect(src).toMatch(/\.from\("receipt_copy_addresses"\)[\s\S]{0,80}\.eq\("token", token\)/);
    const lookups = src.match(/\.from\("payments"\)[\s\S]*?;/g) ?? [];
    expect(lookups.length).toBeGreaterThan(0);
    for (const q of lookups) expect(q).toMatch(/\.eq\("tenant_id", tenantId\)|\.eq\("id", row\.id\)/);
  });

  it('adds no Edge Function: the email route and the receipt function are reused', () => {
    expect(read('supabase/functions/client-pay-direct/index.ts')).toMatch(/handleReceiptCopyEmail/);
    expect(read('supabase/functions/admin-resend-document/index.ts')).toMatch(/receiptFileLinks/);
  });
});
