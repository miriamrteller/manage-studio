import { describe, it, expect } from 'vitest';
import {
  prefilledEmail,
  rowState,
  type ClientContact,
  type ImportedIncome,
} from '@/features/finance-admin/import/importedReceipts';
import {
  importedPaymentRow,
  paidAtForIncomeDate,
  planImportedReceipt,
  SendImportedReceiptsSchema,
  type ImportedIncomeRow,
} from '../../../../supabase/functions/_shared/payments/imported-receipt.ts';
import { manualPaymentMethodFromText } from '@shared/paymentMethods';
import { MAX_RECEIPTS_PER_REQUEST } from '@shared/importedReceipts';
import { receiptNeedsClientEmail } from '@shared/paymentReceipt';
import { buildImportRows, guessColumns, type ImportSettings } from '@/features/finance-admin/import/importRows';

describe('method from the sheet', () => {
  it('reads cash, bank transfer and Bit, and leaves anything else to the studio', () => {
    expect(manualPaymentMethodFromText('BIT')).toBe('bit');
    expect(manualPaymentMethodFromText('Bit / PayBox')).toBe('bit');
    expect(manualPaymentMethodFromText('bank transfer')).toBe('bank_transfer');
    expect(manualPaymentMethodFromText('העברה בנקאית')).toBe('bank_transfer');
    expect(manualPaymentMethodFromText('מזומן')).toBe('cash');
    expect(manualPaymentMethodFromText('AD')).toBeNull();
    expect(manualPaymentMethodFromText('cheque')).toBeNull();
    expect(manualPaymentMethodFromText(null)).toBeNull();
  });
});

const clients: ClientContact[] = [
  { id: 'c1', name: 'Alder F', email: 'k@example.test' },
  { id: 'c2', name: 'Thornby', email: 'thornby@example.test' },
  { id: 'c3', name: 'Thornby B', email: 'thornbyb@example.test' },
  { id: 'c4', name: 'Dana Pemberly', email: 'dana@example.test' },
  { id: 'c5', name: 'No Email', email: null },
];

// Which client a row came from is decided once, in the database (link_imported_income,
// tested in supabase/tests/income-linked-to-clients). The screen only prefills from it.
describe('prefilledEmail', () => {
  // Changed 29 Dec 2026: a receipt always went to the linked client's own email, so the field shows
  // that one. Before, it showed the sheet's while the receipt went to the client's.
  it('shows the linked client\'s own email, where their receipt goes', () => {
    expect(prefilledEmail({ payer_email: 'sheet@example.test', person_id: 'c4' }, clients)).toBe('dana@example.test');
    expect(prefilledEmail({ payer_email: null, person_id: 'c4' }, clients)).toBe('dana@example.test');
  });
  it('else keeps the email from the sheet', () => {
    expect(prefilledEmail({ payer_email: 'sheet@example.test', person_id: 'c5' }, clients)).toBe('sheet@example.test');
    expect(prefilledEmail({ payer_email: 'sheet@example.test', person_id: null }, clients)).toBe('sheet@example.test');
  });
  it('never uses a suggested client: a receipt must not go to a guess', () => {
    expect(prefilledEmail({ payer_email: null, person_id: null }, clients)).toBe('');
  });
  it('leaves it blank when no client is linked, or the client has no email', () => {
    expect(prefilledEmail({ payer_email: null, person_id: null }, clients)).toBe('');
    expect(prefilledEmail({ payer_email: null, person_id: 'c5' }, clients)).toBe('');
  });
});

const base: ImportedIncomeRow = {
  id: '11111111-1111-4111-8111-111111111111',
  tenant_id: 't1',
  income_date: '2026-03-04',
  amount_minor: 120000,
  payer_name: 'Dana Pemberly',
  payer_email: null,
  payment_method: 'bank transfer',
  job_name: 'Pemberly W',
  receipt_book: null,
  receipt_number: null,
  payment_id: null,
};

describe('planImportedReceipt', () => {
  it('sends with everything from the row and the email the studio typed', () => {
    expect(planImportedReceipt(base, 't1', { email: 'Dana@Example.test' }, true)).toEqual({
      ok: true,
      email: 'dana@example.test',
      method: 'bank_transfer',
      name: 'Dana Pemberly',
    });
  });
  it('never sends a row with an old receipt, one already sent, or another studio\'s row', () => {
    expect(planImportedReceipt({ ...base, receipt_number: '17' }, 't1', { email: 'a@b.co' }, true)).toEqual({ ok: false, reason: 'has_old_receipt' });
    expect(planImportedReceipt({ ...base, payment_id: 'p1' }, 't1', { email: 'a@b.co' }, true)).toEqual({ ok: false, reason: 'already_sent' });
    expect(planImportedReceipt(base, 't2', { email: 'a@b.co' }, true)).toEqual({ ok: false, reason: 'not_found' });
  });
  it('asks for what the sheet lacks', () => {
    expect(planImportedReceipt(base, 't1', {}, true)).toEqual({ ok: false, reason: 'no_email' });
    expect(planImportedReceipt({ ...base, payment_method: 'AD' }, 't1', { email: 'a@b.co' }, true)).toEqual({ ok: false, reason: 'no_method' });
    expect(planImportedReceipt({ ...base, payment_method: 'AD' }, 't1', { email: 'a@b.co', method: 'cash' }, true)).toMatchObject({ ok: true, method: 'cash' });
  });
  it('asks for an email only where the invoicing service needs one', () => {
    expect(planImportedReceipt(base, 't1', {}, receiptNeedsClientEmail('takbull'))).toMatchObject({ ok: true, email: null });
    expect(planImportedReceipt(base, 't1', {}, receiptNeedsClientEmail('ypay'))).toEqual({ ok: false, reason: 'no_email' });
  });
  it('uses what the studio saved on the row: the client\'s own email first, and how it was paid', () => {
    const saved = { ...base, payer_email: 'sheet@example.test', person: { email: 'dana@example.test' }, payment_method: 'AD', studio_method: 'paypal' };
    expect(planImportedReceipt(saved, 't1', {}, true)).toMatchObject({ ok: true, email: 'dana@example.test', method: 'paypal' });
  });
});

describe('importedPaymentRow', () => {
  it('is a payment recorded by hand on the day the money arrived, one per row', () => {
    const row = importedPaymentRow({
      tenantId: 't1', personId: 'p1', accountId: null, row: base, name: 'Dana Pemberly', method: 'bank_transfer', currency: 'ils', actorUserId: 'u1',
    });
    expect(row).toMatchObject({
      provider: 'manual',
      provider_payment_ref: `manual_import_${base.id}`,
      payment_method: 'bank_transfer',
      total_amount_minor: 120000,
      currency: 'ILS',
      status: 'succeeded',
      paid_at: '2026-03-04T12:00:00.000Z',
      document_name: 'Dana Pemberly',
      description: 'Pemberly W',
    });
    expect(paidAtForIncomeDate('2026-01-31')).toBe('2026-01-31T12:00:00.000Z');
  });
  it('takes at most MAX_RECEIPTS_PER_REQUEST rows a request', () => {
    const rows = Array.from({ length: MAX_RECEIPTS_PER_REQUEST + 1 }, () => ({ income_id: base.id }));
    expect(SendImportedReceiptsSchema.safeParse({ rows }).success).toBe(false);
    expect(SendImportedReceiptsSchema.safeParse({ rows: rows.slice(0, MAX_RECEIPTS_PER_REQUEST) }).success).toBe(true);
  });
});

describe('rowState', () => {
  const row = { ...base, payment: null } as unknown as ImportedIncome;
  it('tells sent, old receipt and open rows apart', () => {
    expect(rowState(row)).toBe('needs_receipt');
    expect(rowState({ ...row, payment_id: 'p' })).toBe('sent');
    expect(rowState({ ...row, receipt_book: 'A' })).toBe('old_receipt');
  });
});

describe('import keeps the payer email', () => {
  it('guesses the Email column and keeps a valid address on income rows only', () => {
    const headers = ['Date', 'Amount', 'Name', 'Email'];
    const columns = guessColumns(headers);
    expect(columns.map((c) => c.field)).toEqual(['date', 'amount', 'name', 'email']);
    const settings: ImportSettings = { sheetKind: 'income', columns, kindValues: {}, categoryChoices: {}, dateOrder: 'day' };
    const built = buildImportRows(
      [headers, ['01/02/2026', '100', 'Dana', 'Dana@Example.test'], ['02/02/2026', '50', 'Ron', 'not an email']],
      0,
      settings,
      '2026-11-22',
    );
    expect(built.rows[0].email).toBe('dana@example.test');
    expect(built.rows[1].email).toBeUndefined();
  });
});
