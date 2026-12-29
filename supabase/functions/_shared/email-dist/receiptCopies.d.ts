/** Its entry in the release list: shown on OpalSwift's own studio until proven there. */
export declare const RECEIPTS_FOR_ACCOUNTANT_RELEASE_ID = "receipts_for_accountant";
/** The same download for YPay studios, whose receipts have their own links (no proof to wait for). */
export declare const RECEIPTS_FOR_ACCOUNTANT_YPAY_RELEASE_ID = "receipts_for_accountant_ypay";
/** Only Takbull's own mail is read as a receipt copy. */
export declare const RECEIPT_COPY_SENDER_DOMAINS: readonly string[];
/** A copy that matches no payment yet (it can arrive before the payment's notice) is tried again for this long. */
export declare const RECEIPT_COPY_RETRY_HOURS = 72;
/** Receipts bigger than this are not a receipt (a Takbull receipt is a few hundred KB). */
export declare const RECEIPT_COPY_MAX_BYTES: number;
export declare function receiptsAddress(token: string, domain: string): string;
/** Pure: true when the address is this studio's private receipts address (any letter case). */
export declare function isReceiptsAddress(address: string | null | undefined, token: string | null | undefined, domain: string | null | undefined): boolean;
/** Pure: whether the sender is the invoicing service itself. */
export declare function isReceiptCopySender(from: string | null | undefined): boolean;
/**
 * Pure: the receipt number in a copy's file name, e.g. "Invoice 60001 26/12/2026.pdf" -> "60001".
 * The first whole number that isn't part of a date. Null when the file isn't a PDF or has none.
 */
export declare function receiptNumberFromFilename(filename: string | null | undefined): string | null;
export interface ReceiptCopyCandidate {
    id: string;
    external_document_number: string | null;
    document_pdf_path: string | null;
}
export type ReceiptCopyMatch = {
    kind: 'match';
    paymentId: string;
}
/** Already has its file: nothing to do. */
 | {
    kind: 'already_saved';
    paymentId: string;
}
/** No payment with that number yet: tried again later. */
 | {
    kind: 'not_yet';
}
/** More than one payment has that number: never guessed. */
 | {
    kind: 'ambiguous';
};
/** Pure: which of the studio's payments a copy belongs to. Numbers compare without leading zeros. */
export declare function matchReceiptCopy(number: string, candidates: readonly ReceiptCopyCandidate[]): ReceiptCopyMatch;
/**
 * A downloaded receipt's file name (owner, 29 Dec 2026): "receipt number - client - what was paid
 * for" (the package for a project or shoot, the class or item otherwise). A part that isn't known
 * is left out, never guessed; with none known it is just the word. Hebrew is kept; characters
 * Windows won't take are removed, and the name stays short enough to unzip anywhere.
 */
export declare function receiptFileName(input: {
    number: string | null;
    client: string | null;
    item: string | null;
    word: string;
}): string;
//# sourceMappingURL=receiptCopies.d.ts.map