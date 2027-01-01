import { isRefundDocumentCheck, receiptBox, type ReceiptPaymentFacts } from './paymentReceipt.js';
import { rowState, type ImportedRowFacts } from './importedReceipts.js';
import type { OwedItem } from './owed.js';

/**
 * Finance > Payments "To do" rules (owner, 28 Dec 2026), kept here so the Payments page and
 * the AI assistant link (agentLink.ts) count the same things:
 * - Needs a receipt: payments the receipt box would offer a receipt for, and imported sheet
 *   rows that can still get one.
 * - Needs recording: money a client says they paid (a screenshot on what they owe).
 */

/** The most payments looked at for "Needs a receipt" (newest first). */
export const NEEDS_RECEIPT_LIMIT = 500;

/**
 * The payment columns "Needs a receipt" reads: manual payments (provider manual), money in
 * (succeeded, partially refunded), with no receipt number yet, newest first.
 */
export const NEEDS_RECEIPT_PAYMENT_SELECT =
  'id, status, charge_type, provider, payment_method, external_document_id, external_document_number, invoice_url, document_pdf_path, ' +
  'document_sent_at, document_sent_via, document_send_after_issue, issued_document_kind, total_amount_minor, currency, paid_at, ' +
  'document_queue(status, document_kind, created_at, last_error), ' +
  'person:people!payments_person_id_fkey(id, name, email, no_receipts_or_sign_in)';

/** Receipt box states that still need the studio: no receipt yet, or one to check. */
const NEEDS_RECEIPT_STATES = new Set(['can_create', 'unsure']);

/** Pure: the payments that still need a receipt, by the receipt box's own rule. */
export function paymentsNeedingReceipt<P extends ReceiptPaymentFacts & { person?: { email: string | null } | null }>(
  payments: P[],
  invoicingProvider: string | null | undefined,
): P[] {
  return payments.filter((p) => {
    const box = receiptBox(p, { invoicingProvider, clientEmail: p.person?.email });
    // A refund's unclear credit document is checked on the refund itself, not in this list of receipts.
    return NEEDS_RECEIPT_STATES.has(box.state) && !isRefundDocumentCheck(box);
  });
}

/** Pure: imported sheet rows that can still get a receipt. */
export function importedNeedingReceipt<R extends ImportedRowFacts>(rows: R[]): R[] {
  return rows.filter((r) => rowState(r) === 'needs_receipt');
}

/** Pure: what a client owes where they sent a payment screenshot the studio hasn't recorded. */
export function owedWithScreenshot(items: OwedItem[]): OwedItem[] {
  return items.filter((i) => i.proofSent);
}
