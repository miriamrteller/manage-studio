import { type ReceiptPaymentFacts } from './paymentReceipt.js';
import { type ImportedRowFacts } from './importedReceipts.js';
import type { OwedItem } from './owed.js';
/**
 * Finance > Payments "To do" rules (owner, 28 Dec 2026), kept here so the Payments page and
 * the AI assistant link (agentLink.ts) count the same things:
 * - Needs a receipt: payments the receipt box would offer a receipt for, and imported sheet
 *   rows that can still get one.
 * - Needs recording: money a client says they paid (a screenshot on what they owe).
 */
/** The most payments looked at for "Needs a receipt" (newest first). */
export declare const NEEDS_RECEIPT_LIMIT = 500;
/**
 * The payment columns "Needs a receipt" reads: manual payments (provider manual), money in
 * (succeeded, partially refunded), with no receipt number yet, newest first.
 */
export declare const NEEDS_RECEIPT_PAYMENT_SELECT: string;
/** Pure: the payments that still need a receipt, by the receipt box's own rule. */
export declare function paymentsNeedingReceipt<P extends ReceiptPaymentFacts & {
    person?: {
        email: string | null;
    } | null;
}>(payments: P[], invoicingProvider: string | null | undefined): P[];
/** Pure: imported sheet rows that can still get a receipt. */
export declare function importedNeedingReceipt<R extends ImportedRowFacts>(rows: R[]): R[];
/** Pure: what a client owes where they sent a payment screenshot the studio hasn't recorded. */
export declare function owedWithScreenshot(items: OwedItem[]): OwedItem[];
//# sourceMappingURL=paymentsTodo.d.ts.map