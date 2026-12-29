/* @ts-self-types="./importedReceipts.d.ts" */
/**
 * Finance -> Import -> "Send receipt": at most this many rows per request. Each row waits for
 * its receipt to be issued and emailed (a few seconds each), and an Edge Function must answer
 * within 150 seconds on the Free plan (https://supabase.com/docs/guides/functions/limits), so
 * a group stays small enough to finish well inside that (27 Dec 2026: was 50).
 */
export const MAX_RECEIPTS_PER_REQUEST = 10;
/** Starts payments.provider_payment_ref of a payment made from an imported row; the row's id follows. */
export const IMPORTED_PAYMENT_REF = 'manual_import_';
/**
 * Pure: whether a payment came from the studio's own sheet. Its client is never emailed the receipt
 * unless the studio ticks it for that receipt (owner, 29 Dec 2026).
 */
export function isImportedPayment(payment) {
    return payment.provider_payment_ref?.startsWith(IMPORTED_PAYMENT_REF) === true;
}
/** Pure: a row already sent, one with a receipt from before, one that isn't money in, or one that needs a receipt. */
export function rowState(row) {
    if (row.payment_id)
        return 'sent';
    if (row.receipt_number || row.receipt_book)
        return 'old_receipt';
    if (!(row.amount_minor > 0))
        return 'not_positive';
    return 'needs_receipt';
}
