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
};
