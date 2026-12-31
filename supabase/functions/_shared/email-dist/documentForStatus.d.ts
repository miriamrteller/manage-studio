/**
 * Which document a studio issues for a sale, from its business status alone (owner, 31 Dec 2026:
 * "if all morshe needs the same document, there is no reason for the user to change more than
 * 'morshe'", and the same for patur). The studio sets one thing, its business status in
 * Settings > Legal documents, and every invoicing service's document type follows it.
 *
 * Held in the database by private.document_types_follow_business_status (migration
 * 20261231105527), which sets tenants.ypay_document_type, green_invoice_document_type and
 * takbull_document_type on every save. This file is the same rule for the screens;
 * document-for-status.test.ts checks the two agree. Documents already issued never change:
 * they keep payments.issued_document_kind. [[ACCOUNTANT: confirm]] the mapping (item A1 of the lawyer list).
 */
import type { IssuedDocumentKind } from './documentKind.js';
export declare const BUSINESS_STATUSES: readonly ["not_registered", "osek_patur", "osek_murshe", "company"];
export type BusinessStatus = (typeof BUSINESS_STATUSES)[number];
/** Exempt dealers and studios not yet registered issue a receipt (they charge no VAT). */
export declare const RECEIPT_STATUSES: readonly BusinessStatus[];
/** Licensed dealers and companies issue a tax invoice-receipt. */
export declare const TAX_INVOICE_STATUSES: readonly BusinessStatus[];
/** Null when no business status is set yet: the stored document type is left as it is. */
export declare function saleDocumentForStatus(status: string | null | undefined): Extract<IssuedDocumentKind, 'receipt' | 'tax_invoice_receipt'> | null;
/** Each service's code for the two documents. */
export declare const SALE_DOCUMENT_CODES: {
    readonly ypay: {
        readonly receipt: 108;
        readonly tax_invoice_receipt: 109;
    };
    readonly green_invoice: {
        readonly receipt: 400;
        readonly tax_invoice_receipt: 320;
    };
    readonly takbull: {
        readonly receipt: 400;
        readonly tax_invoice_receipt: 320;
    };
};
//# sourceMappingURL=documentForStatus.d.ts.map