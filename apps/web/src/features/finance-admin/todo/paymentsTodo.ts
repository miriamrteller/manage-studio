import { receiptBox } from '@shared/paymentReceipt';
import type { OwedItem } from '@shared/owed';
import { supabase } from '@/lib/supabase';
import type { ReceiptPayment } from '@/features/receipts/paymentReceiptService';
import { rowState, type ImportedIncome } from '../import/importedReceipts';

/**
 * Finance > Payments "To do" (owner, 28 Dec 2026: "not being able to filter those who need
 * invoices made or payments recorded"). Two lists, each built from the records and rules that
 * already exist, never a copy:
 * - Needs a receipt: payments the receipt box (@shared/paymentReceipt) would offer a receipt for,
 *   and rows from an imported sheet that can still get one (rowState).
 * - Needs recording: money a client says they paid (a screenshot on what they owe), cash the
 *   teachers noted, and screenshots forwarded to the studio's payments address.
 */

export const PAYMENTS_TODO_RELEASE = 'payments_todo';

export type PaymentsTodoTab = 'all' | 'receipts' | 'record';

/** Pure: the tab named in the address (?todo=receipts|record), else All payments. */
export function todoTabFrom(value: string | null | undefined): PaymentsTodoTab {
  return value === 'receipts' || value === 'record' ? value : 'all';
}

/** The most payments looked at for "Needs a receipt" (newest first). */
export const NEEDS_RECEIPT_LIMIT = 500;

/** Receipt box states that still need the studio: no receipt yet, or one to check. */
const NEEDS_RECEIPT_STATES = new Set(['can_create', 'unsure']);

/** Pure: the payments that still need a receipt, by the receipt box's own rule. */
export function paymentsNeedingReceipt<P extends ReceiptPayment>(
  payments: P[],
  invoicingProvider: string | null | undefined,
): P[] {
  return payments.filter((p) =>
    NEEDS_RECEIPT_STATES.has(receiptBox(p, { invoicingProvider, clientEmail: p.person?.email }).state),
  );
}

/** Pure: imported sheet rows that can still get a receipt. */
export function importedNeedingReceipt(rows: ImportedIncome[]): ImportedIncome[] {
  return rows.filter((r) => rowState(r) === 'needs_receipt');
}

/** Pure: what a client owes where they sent a payment screenshot the studio hasn't recorded. */
export function owedWithScreenshot(items: OwedItem[]): OwedItem[] {
  return items.filter((i) => i.proofSent);
}

export interface PaymentToReceipt extends ReceiptPayment {
  paid_at: string | null;
}

export const PaymentsTodoService = {
  /**
   * Money the studio recorded that has no receipt number yet (the receipt box decides the rest).
   * Card payments get their document with the charge, so only manual ones are read.
   */
  async paymentsWithoutReceipt(tenantId: string): Promise<PaymentToReceipt[]> {
    const { data, error } = await supabase
      .from('payments')
      .select(
        'id, status, charge_type, provider, payment_method, external_document_id, external_document_number, invoice_url, document_pdf_path, ' +
          'document_sent_at, document_sent_via, total_amount_minor, currency, paid_at, ' +
          'document_queue(status, document_kind, created_at, last_error), ' +
          'person:people!payments_person_id_fkey(id, name, email)',
      )
      .eq('tenant_id', tenantId)
      .eq('provider', 'manual')
      .in('status', ['succeeded', 'partially_refunded'])
      .is('external_document_id', null)
      .is('external_document_number', null)
      .order('paid_at', { ascending: false, nullsFirst: false })
      .limit(NEEDS_RECEIPT_LIMIT);
    if (error) throw error;
    return (data ?? []) as unknown as PaymentToReceipt[];
  },
};
