/**
 * Which tax document was actually issued for a payment (payments.issued_document_kind).
 *
 * The finance page and the accountant export show VAT from this, never from business
 * status. NULL / undefined = unknown: the provider issued it and didn't say which type.
 */
export declare const ISSUED_DOCUMENT_KINDS: readonly ["receipt", "tax_invoice_receipt", "credit_note"];
export type IssuedDocumentKind = (typeof ISSUED_DOCUMENT_KINDS)[number];
/** YPay docType: 108 receipt (קבלה), 109 invoice-receipt (חשבונית מס-קבלה). Anything else: unknown. */
export declare function documentKindFromYpayDocType(docType: number | string | null | undefined): IssuedDocumentKind | null;
/** Green Invoice document type: 320 tax invoice-receipt, 400 receipt, 330 credit invoice. */
export declare function documentKindFromGreenInvoiceType(type: number | string | null | undefined): IssuedDocumentKind | null;
/**
 * Takbull DocumentType: 320 tax invoice-receipt, 400 receipt; credits 330 / 355
 * (tax invoice credit) and 401 (receipt credit). Anything else: unknown.
 */
export declare function documentKindFromTakbullType(type: number | string | null | undefined): IssuedDocumentKind | null;
//# sourceMappingURL=documentKind.d.ts.map