/**
 * Owner, 29 Dec 2026: "receipts - when an old row can't work there needs to be a clear error/warning
 * why", "it wasn't working because the paid by wasn't filled in". The reasons themselves: what a row
 * still needs, what the invoicing service's refusal means, and that nothing is left out of the lists.
 * The screens: receipt-reasons-screen.test.tsx.
 * Run: pnpm -C apps/web test receipt-reasons.test.ts
 */
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { RECEIPT_PROBLEMS, receiptProblemFrom } from '@shared/receiptProblems';
import { receiptBox } from '@shared/paymentReceipt';
import en from '@/i18n/en.json';
import he from '@/i18n/he.json';
import { allPages } from '@/lib/allPages';
import { importedRowNeeds, type ImportedIncome } from '@/features/finance-admin/import/importedReceipts';
import { receiptLists } from '@/features/finance-admin/todo/useReceiptLists';
import { ypayErrorMessage } from '../../../../supabase/functions/_shared/payments/ypay/errors.ts';
import { notMadeReason } from '../../../../supabase/functions/_shared/payments/imported-receipt.ts';

describe('what a row still needs', () => {
  const sheet = { payer_name: 'Orla Marlow' };
  it.each([
    ['nothing missing', sheet, 'orla@example.com', 'cash', []],
    ['"Paid by" empty', sheet, 'orla@example.com', null, ['method']],
    ['no name', { payer_name: ' ' }, 'orla@example.com', 'cash', ['name']],
    ['no name in the sheet, joined to a client', { payer_name: null, person_id: 'c1', person: { name: 'Orla', email: 'o@example.com' } }, 'o@example.com', 'cash', []],
    ['no email', sheet, '', 'cash', ['email']],
    ['half an email', sheet, 'orla@', 'cash', ['email_incomplete']],
    ['several', { payer_name: null }, '', null, ['method', 'name', 'email']],
  ] as const)('%s', (_what, row, email, method, needs) => {
    expect(importedRowNeeds(row as never, email, method, true)).toEqual(needs);
  });

  it('an email that belongs to another client is said before the service refuses it', () => {
    const clients = [{ id: 'c2', name: 'Dana Quill', email: 'Dana@example.com' }] as never;
    const joined = { payer_name: 'Orla', person_id: 'c1', person: { name: 'Orla', email: null } } as never;
    expect(importedRowNeeds(joined, 'dana@example.com', 'cash', true, clients)).toEqual(['email_in_use']);
    expect(importedRowNeeds(joined, 'orla@example.com', 'cash', true, clients)).toEqual([]);
  });

  it('a service that needs no email asks for none', () => {
    expect(importedRowNeeds(sheet as never, '', 'cash', false)).toEqual([]);
  });
});

describe('what the invoicing service answered', () => {
  const said = (code: number) => receiptProblemFrom(`YPay document failed: ${ypayErrorMessage(code)} (responseCode ${code})`);
  it.each([
    [5003, 'email_wrong'], [5004, 'name_wrong'], [5005, 'business_number'], [3007, 'tax_authority'], [1101, 'currency'],
    [2001, 'connection'], [1001, 'connection'], [1004, 'connection'], [2002, 'busy'], [3006, 'busy'], [3022, 'unknown'],
  ] as const)('YPay %s is %s', (code, problem) => {
    expect(said(code)).toBe(problem);
  });

  it('our own refusals, word for word as the code writes them', () => {
    const dir = resolve(process.cwd(), '../../supabase/functions/_shared/invoicing');
    const code = (d: string): string =>
      readdirSync(d, { withFileTypes: true }).map((f) => (f.isDirectory() ? code(resolve(d, f.name)) : f.name.endsWith('.ts') ? readFileSync(resolve(d, f.name), 'utf8') : '')).join('\n');
    const all = code(dir);
    for (const [text, problem] of [
      ["requires the payer's email", 'email_missing'],
      ['Payer person not found', 'no_client'],
      ['missing person_id', 'no_client'],
      ['standalone issuance is not supported', 'not_supported'],
      ['is not implemented yet', 'not_supported'],
      ['exposes no credit-note API', 'not_supported'],
      ['Invoicing credentials not configured', 'connection'],
      ['Invoicing API key or secret missing', 'connection'],
    ] as const) {
      expect(all, text).toContain(text);
      expect(receiptProblemFrom(text), text).toBe(problem);
    }
  });

  it('nothing or something new is "unknown", never a guess, and every reason has words in both languages', () => {
    expect(receiptProblemFrom(null)).toBe('unknown');
    expect(receiptProblemFrom('Something new')).toBe('unknown');
    for (const problem of RECEIPT_PROBLEMS) {
      expect(en.finance.receipt_problem[problem], problem).toBeTruthy();
      expect(he.finance.receipt_problem[problem], problem).toBeTruthy();
    }
  });
});

const queue = (status: string, last_error: string | null = null) => [{ id: 'q', status, document_kind: 'sale', last_error, created_at: '2026-12-01T10:00:00Z' }];
const payment = (over: Record<string, unknown> = {}) => ({
  id: 'p1', status: 'succeeded', charge_type: 'initial', provider: 'manual', provider_payment_ref: 'manual_import_i1', payment_method: 'cash', external_document_id: null,
  external_document_number: null, invoice_url: null, document_pdf_path: null, document_sent_at: null, document_sent_via: null, document_send_after_issue: false,
  issued_document_kind: null, paid_at: '2026-08-01T12:00:00Z', total_amount_minor: 45000, currency: 'ILS', document_queue: [], person: { id: 'c1', name: 'Orla', email: 'orla@example.com' }, ...over,
});
const income = (id: string, over: Partial<ImportedIncome> = {}) =>
  ({ id, income_date: '2026-08-01', amount_minor: 45000, payer_name: 'Orla Marlow', payer_email: 'orla@example.com', payment_method: 'Bit', payment_id: null, payment: null, person_id: null, person: null, receipt_book: null, receipt_number: null, ...over }) as ImportedIncome;
const lists = (imported: ImportedIncome[]) =>
  receiptLists({ imported, withoutReceipt: [], withReceipt: [], clients: [], invoicingProvider: 'ypay', source: 'all', search: '', madeNow: new Set() });

describe('nothing is left out', () => {
  const box = (p: Record<string, unknown>) => receiptBox(p as never, { invoicingProvider: 'ypay', clientEmail: 'orla@example.com' });

  it('a receipt the service refused: the payment says why and can be made again', () => {
    const refused = payment({ document_queue: queue('dead', 'YPay document failed: Contact — invalid email format (responseCode 5003)') });
    expect(box(refused)).toMatchObject({ state: 'can_create', problem: 'email_wrong' });
    expect(notMadeReason(box(refused))).toBe('refused');
    expect(notMadeReason(box(payment({ document_queue: queue('pending') })))).toBeNull();
  });

  // Bug: it sat under "made, not sent", with no reason.
  it('and it is among those that need a receipt, never "made, not sent"', () => {
    const refused = payment({ document_queue: queue('dead', 'HTTP 500') });
    const out = lists([income('i1', { payment_id: 'p1', payment: refused as never })]);
    expect(out.open.map((l) => l.key)).toHaveLength(1);
    expect(out.notSent).toEqual([]);
  });

  it('zero or less has a list of its own, that says a receipt can’t be made', () => {
    const out = lists([income('i1', { amount_minor: 0 }), income('i2', { amount_minor: -500 }), income('i3')]);
    expect(out.never).toHaveLength(2);
    expect(out.open).toHaveLength(1);
    expect(out.total).toBe(3);
  });

  it('reads every page, not only the first thousand', async () => {
    const rows = Array.from({ length: 2300 }, (_, i) => i);
    const asked: Array<[number, number]> = [];
    const got = await allPages<number>(async (from, to) => {
      asked.push([from, to]);
      return { data: rows.slice(from, to + 1), error: null };
    });
    expect(got).toEqual(rows);
    expect(asked).toEqual([[0, 999], [1000, 1999], [2000, 2999]]);
    await expect(allPages(async () => ({ data: null, error: new Error('no') }))).rejects.toThrow('no');
  });
});
