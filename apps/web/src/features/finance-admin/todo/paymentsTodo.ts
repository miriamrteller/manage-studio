import { supabase } from '@/lib/supabase';
import { NEEDS_RECEIPT_LIMIT, NEEDS_RECEIPT_PAYMENT_SELECT } from '@shared/paymentsTodo';
import type { ReceiptPayment } from '@/features/receipts/paymentReceiptService';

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

/** Which payments the Receipts tab shows: every one, or only those from the studio's own sheet, or only those recorded here. */
export type ReceiptSource = 'all' | 'imported' | 'here';

/** Pure: the source named in the address (?from=import), so the end of an import opens its own payments. */
export function receiptSourceFrom(value: string | null | undefined): ReceiptSource {
  return value === 'import' ? 'imported' : value === 'here' ? 'here' : 'all';
}

/** The Receipts tab showing only imported payments: where an import ends. */
export const IMPORTED_RECEIPTS_PATH = '/admin/finance/payments?todo=receipts&from=import';

/** Finance › Old payment receipts (owner, 29 Dec 2026): the same list of imported payments, in its own tab. */
export const OLD_PAYMENTS_PATH = '/admin/finance/old-payments';

/** On the release list: the tab, and the links that open it in place of Payments › Receipts. */
export const OLD_PAYMENTS_RELEASE = 'old_payments_tab';

// The "To do" rules live in packages/shared (28 Dec 2026), so the AI assistant link counts the same.
export {
  NEEDS_RECEIPT_LIMIT,
  importedNeedingReceipt,
  owedWithScreenshot,
  paymentsNeedingReceipt,
} from '@shared/paymentsTodo';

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
      .select(NEEDS_RECEIPT_PAYMENT_SELECT)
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

  /** Money the studio recorded that has its receipt, newest first: to open, send, or send again. */
  async paymentsWithReceipt(tenantId: string): Promise<PaymentToReceipt[]> {
    const { data, error } = await supabase
      .from('payments')
      .select(NEEDS_RECEIPT_PAYMENT_SELECT)
      .eq('tenant_id', tenantId)
      .eq('provider', 'manual')
      .in('status', ['succeeded', 'partially_refunded'])
      .or('external_document_id.not.is.null,external_document_number.not.is.null')
      .order('paid_at', { ascending: false, nullsFirst: false })
      .limit(NEEDS_RECEIPT_LIMIT);
    if (error) throw error;
    return (data ?? []) as unknown as PaymentToReceipt[];
  },
};
