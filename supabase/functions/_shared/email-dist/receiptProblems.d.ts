/**
 * Why a receipt wasn't made, in reasons the app can put into words (owner, 29 Dec 2026: "when an
 * old row can't work there needs to be a clear error/warning why"). The invoicing service's answer is
 * kept on document_queue.last_error; this turns it into one reason, the same for every service and
 * for receipts refused before today. What it can't tell stays 'unknown', shown with the answer itself.
 */
export declare const RECEIPT_PROBLEMS: readonly ["email_missing", "email_wrong", "name_wrong", "business_number", "connection", "tax_authority", "currency", "not_supported", "no_client", "busy", "unknown"];
export type ReceiptProblem = (typeof RECEIPT_PROBLEMS)[number];
/** Pure: the reason behind an invoicing service's answer. */
export declare function receiptProblemFrom(lastError: string | null | undefined): ReceiptProblem;
//# sourceMappingURL=receiptProblems.d.ts.map