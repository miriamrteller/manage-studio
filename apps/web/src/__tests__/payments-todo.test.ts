/**
 * Finance > Payments "To do" (owner, 28 Dec 2026: "not being able to filter those who need
 * invoices made or payments recorded"). The lists come from the rules that already decide each
 * record (the receipt box, imported rows, what clients owe), so they can't disagree with them.
 * Run: pnpm -C apps/web test payments-todo.test.ts
 */
import { describe, it, expect, vi } from 'vitest';
import type { OwedItem } from '@shared/owed';
import { RELEASES } from '@shared/releases';
import { receiptForManualPaymentPossible } from '@shared/paymentReceipt';
import en from '../i18n/en.json';
import he from '../i18n/he.json';

vi.mock('@/lib/supabase', () => ({ supabase: {} }));

import {
  PAYMENTS_TODO_RELEASE,
  importedNeedingReceipt,
  owedWithScreenshot,
  paymentsNeedingReceipt,
  todoTabFrom,
} from '../features/finance-admin/todo/paymentsTodo';
import { importedRowReady, type ImportedIncome } from '../features/finance-admin/import/importedReceipts';
import type { ReceiptPayment } from '../features/receipts/paymentReceiptService';

function payment(over: Partial<ReceiptPayment> = {}): ReceiptPayment {
  return {
    id: 'p1',
    status: 'succeeded',
    charge_type: 'adjustment',
    provider: 'manual',
    payment_method: 'cash',
    external_document_id: null,
    external_document_number: null,
    invoice_url: null,
    document_queue: [],
    total_amount_minor: 10000,
    currency: 'ILS',
    person: { id: 'c1', name: 'Lumen', email: 'client@example.com' },
    ...over,
  };
}

function income(over: Partial<ImportedIncome> = {}): ImportedIncome {
  return {
    id: 'i1',
    income_date: '2026-12-01',
    amount_minor: 5000,
    payer_name: 'Quill',
    payer_email: null,
    payment_method: 'cash',
    job_name: null,
    receipt_book: null,
    receipt_number: null,
    payment_id: null,
    person_id: null,
    person_set_by_studio: false,
    suggested_person_id: null,
    payment: null,
    ...over,
  };
}

describe('Needs a receipt', () => {
  it('lists recorded money with no receipt, and a receipt the service may have made (to check)', () => {
    const rows = [
      payment({ id: 'none' }),
      payment({ id: 'unsure', document_queue: [{ status: 'unsure', document_kind: 'sale', created_at: '2026-12-01T00:00:00Z' }] }),
    ];
    expect(paymentsNeedingReceipt(rows, 'ypay').map((p) => p.id)).toEqual(['none', 'unsure']);
  });

  it('leaves out payments that have one, are being made, are refunds or not paid', () => {
    const rows = [
      payment({ id: 'made', external_document_number: '1001' }),
      payment({ id: 'making', document_queue: [{ status: 'pending', document_kind: 'sale', created_at: '2026-12-01T00:00:00Z' }] }),
      payment({ id: 'refund', charge_type: 'refund' }),
      payment({ id: 'pending', status: 'pending' }),
      payment({ id: 'card', provider: 'takbull', payment_method: 'card' }),
    ];
    expect(paymentsNeedingReceipt(rows, 'ypay')).toEqual([]);
  });

  it('is empty when the studio makes no receipts', () => {
    expect(paymentsNeedingReceipt([payment()], 'none')).toEqual([]);
  });

  it('is only for services that make receipts for payments recorded by hand', () => {
    expect(['ypay', 'takbull', 'green_invoice'].map(receiptForManualPaymentPossible)).toEqual([true, true, true]);
    expect(['none', 'grow', 'icount', 'invoice4u', 'tranzila', 'yesh', null].some(receiptForManualPaymentPossible)).toBe(false);
  });

  it('takes only sheet rows that can still get one (never a row with an old receipt number)', () => {
    const rows = [
      income({ id: 'open' }),
      income({ id: 'sent', payment_id: 'p9' }),
      income({ id: 'old', receipt_number: '55' }),
      income({ id: 'zero', amount_minor: 0 }),
    ];
    expect(importedNeedingReceipt(rows).map((r) => r.id)).toEqual(['open']);
  });

  it('a sheet row is ready to send with an email, a way it was paid and a name', () => {
    expect(importedRowReady(income(), 'a@example.com', 'cash', true)).toBe(true);
    expect(importedRowReady(income(), '', 'cash', true)).toBe(false);
    // Only where the invoicing service needs one (29 Dec 2026); half an email never passes.
    expect(importedRowReady(income(), '', 'cash', false)).toBe(true);
    expect(importedRowReady(income(), 'a@exa', 'cash', false)).toBe(false);
    expect(importedRowReady(income(), 'a@example.com', null, true)).toBe(false);
    expect(importedRowReady(income({ payer_name: ' ' }), 'a@example.com', 'cash', true)).toBe(false);
  });
});

describe('Needs recording', () => {
  it('lists what clients owe where they sent a screenshot', () => {
    const items = [{ key: 'a', proofSent: true }, { key: 'b', proofSent: false }] as OwedItem[];
    expect(owedWithScreenshot(items).map((i) => i.key)).toEqual(['a']);
  });
});

describe('tabs and words', () => {
  it('opens the tab named in the address, else All payments', () => {
    expect(todoTabFrom('receipts')).toBe('receipts');
    expect(todoTabFrom('record')).toBe('record');
    expect(todoTabFrom('other')).toBe('all');
    expect(todoTabFrom(null)).toBe('all');
  });

  it('is on the release list, with What\'s new words in English and Hebrew', () => {
    // For every studio at once, "Get new features early" or not (owner, 29 Dec 2026).
    expect(RELEASES.find((r) => r.id === PAYMENTS_TODO_RELEASE)).toMatchObject({ gated: false });
    for (const lang of [en, he] as Array<{ whats_new: { items: Record<string, { title?: string; body?: string }> } }>) {
      expect(lang.whats_new.items[PAYMENTS_TODO_RELEASE]?.title).toBeTruthy();
      expect(lang.whats_new.items[PAYMENTS_TODO_RELEASE]?.body).toBeTruthy();
    }
  });
});
