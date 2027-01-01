import { type IssuedDocumentKind } from './documentKind.js';
import { RECEIPT_FOUND_IN_PROVIDER } from './paymentDocuments.js';
import { type ReceiptProblem } from './receiptProblems.js';
/**
 * The receipt box (owner, 24 Dec 2026; 29 Dec 2026: "the create and send must be separate").
 * Make receipt makes it and sends nothing. Once made, Open receipt opens it and Send receipt sends
 * that same one by email or WhatsApp, as often as needed. A payment never gets a second receipt.
 *
 * Written once here: the app shows the box from it and the Edge Function
 * (admin-resend-document) refuses anything it doesn't allow.
 */
export declare const RECEIPT_SENT_VIA: readonly ["email", "whatsapp"];
export type ReceiptSentVia = (typeof RECEIPT_SENT_VIA)[number];
/**
 * Invoicing services whose own documentation says a receipt needs the client's email.
 * YPay's Document Generator: contact.email is required (YPay API v2.1, section 7.5,
 * https://ypay.co.il/assets/files/api/ypay_api_documentation.pdf). Others are not listed:
 * nothing is assumed about them.
 */
export declare const RECEIPT_NEEDS_CLIENT_EMAIL: readonly string[];
/** Pure: whether this studio's invoicing service needs the client's email to make a receipt. */
export declare function receiptNeedsClientEmail(invoicingProvider: string | null | undefined): boolean;
/**
 * Card services that may email the client their own receipt when the client types an email on the
 * service's page: OpalSwift can't switch that off (their API has no way), so the tick says so.
 * YPay isn't here: it is told not to email.
 */
export declare const CARD_SERVICE_MAY_EMAIL_RECEIPT: readonly string[];
export { RECEIPT_FOUND_IN_PROVIDER };
/** document_queue statuses that hold the one receipt a payment may get. */
export declare const RECEIPT_QUEUE_HOLDS: readonly ["pending", "processing", "unsure"];
/** Why a press on the receipt box was refused (the app words each one, EN and HE). */
export type ReceiptRefusal = 'not_found' | 'not_possible' | 'email_needed' | 'email_in_use' | 'no_client' | 'no_link' | 'not_unsure'
/** The studio ticked "No receipts sent, and no sign-in, for this client": it can be made and opened, never sent. */
 | 'no_receipts_for_client'
/** From the studio's old system and marked "Don't send this receipt to the client". */
 | 'marked_not_to_send' | 'not_sent';
export interface ReceiptQueueRow {
    status: string;
    document_kind: string;
    created_at: string;
    last_error?: string | null;
}
export interface ReceiptPaymentFacts {
    status: string;
    charge_type: string | null;
    provider: string | null;
    payment_method: string | null;
    external_document_id: string | null;
    external_document_number: string | null;
    invoice_url: string | null;
    /** Our own stored copy of the receipt (legal-documents bucket), when we have one. */
    document_pdf_path?: string | null;
    document_sent_at?: string | null;
    document_sent_via?: string | null;
    /** False when the studio made it without sending it (Make receipt). */
    document_send_after_issue?: boolean | null;
    /** What the invoicing service issued, when it said so. */
    issued_document_kind?: IssuedDocumentKind | string | null;
    paid_at?: string | null;
    document_queue?: ReceiptQueueRow[] | null;
}
/** The word the box uses for a payment's document. */
export type ReceiptWord = 'receipt' | 'invoice' | 'document';
/**
 * Pure: what to call this payment's document: what was issued (documentWordFor). When the service
 * didn't say, money the studio recorded has a receipt, and a card payment gets the neutral word.
 */
export declare function receiptWord(payment: Pick<ReceiptPaymentFacts, 'issued_document_kind' | 'payment_method'>): ReceiptWord;
/** Sends are written on the payment from this day (migration 20261224144211). */
export declare const RECEIPT_SENDS_KNOWN_FROM = "2026-12-24";
/**
 * Pure: may the box say "not sent yet"? Documents from before sends were written down were emailed
 * on their own, so for those we don't know, and say nothing.
 */
export declare function receiptNotSentIsKnown(payment: Pick<ReceiptPaymentFacts, 'document_sent_at' | 'document_send_after_issue' | 'paid_at'>): boolean;
export type ReceiptBox = 
/** Nothing to do here: not paid, a refund, a card payment's own document, or no receipts. */
{
    state: 'hidden';
}
/** No receipt yet. needsEmail: the invoicing service needs the client's email first. */
 | {
    state: 'can_create';
    needsEmail: boolean;
    /** It was tried and the invoicing service refused: why, and the service's own answer. */
    problem?: ReceiptProblem;
    answer?: string | null;
}
/** Asked for; the invoicing service hasn't answered yet. retrying: it had trouble, and is asked again on its own. */
 | {
    state: 'making';
    retrying?: boolean;
}
/** The invoicing service didn't answer in time: it may or may not have made it. Never retried on its own.
 *  refund: it is a refund's credit document, not a receipt. */
 | {
    state: 'unsure';
    refund?: true;
}
/** The studio found it in their invoicing service; send it from there. refund: a refund's credit document. */
 | {
    state: 'made_in_provider';
    refund?: true;
} | {
    state: 'made';
    number: string | null;
    url: string | null;
    /** We hold the receipt's file or a link to it: Open receipt can open it. */
    canOpen: boolean;
    sentAt: string | null;
    sentVia: ReceiptSentVia | null;
};
/**
 * Pure: whether this studio's invoicing service makes a receipt for money recorded by hand (cash,
 * bank transfer, Bit), a payment from an imported sheet included. Where it can't, no Make receipt shows.
 */
export declare function receiptForManualPaymentPossible(invoicingProvider: string | null | undefined): boolean;
/**
 * The box is a refund's credit-document check ("did you find it?" or "it's there"). It belongs on
 * the refund itself, not in the lists of receipts to make or send. A refund whose credit document
 * was made is an ordinary "made" box and stays in those lists.
 */
export declare function isRefundDocumentCheck(box: ReceiptBox): boolean;
/** Pure: what the receipt box shows for this payment. */
export declare function receiptBox(payment: ReceiptPaymentFacts, ctx: {
    invoicingProvider: string | null | undefined;
    clientEmail: string | null | undefined;
}): ReceiptBox;
/**
 * Pure: an invoicing service's call ended without a clear answer, so it may have made the
 * document. The one rule for every invoicing service. True when there is no HTTP status and no
 * error code (timed out, connection dropped), any server error with no error code (500, 502, 503,
 * 504: no service's own documents say nothing is made then, #1443), or a success status with
 * nothing we can read. Only a clear refusal (the service's own error code, or a 4xx) is safe to
 * try again, because a second numbered document is worse than asking the studio to check once.
 */
export declare function invoicingOutcomeUnknown(input: {
    httpStatus?: number | null;
    code?: number | null;
}): boolean;
//# sourceMappingURL=paymentReceipt.d.ts.map