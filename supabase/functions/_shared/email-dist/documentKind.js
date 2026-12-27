/* @ts-self-types="./documentKind.d.ts" */
/**
 * Which tax document was actually issued for a payment (payments.issued_document_kind).
 *
 * The finance page and the accountant export show VAT from this, never from business
 * status. NULL / undefined = unknown: the provider issued it and didn't say which type.
 */
export const ISSUED_DOCUMENT_KINDS = ['receipt', 'tax_invoice_receipt', 'credit_note'];
/** YPay docType: 108 receipt (קבלה), 109 invoice-receipt (חשבונית מס-קבלה). Anything else: unknown. */
export function documentKindFromYpayDocType(docType) {
    const n = Number(docType);
    if (n === 108)
        return 'receipt';
    if (n === 109)
        return 'tax_invoice_receipt';
    return null;
}
/** Green Invoice document type: 320 tax invoice-receipt, 400 receipt, 330 credit invoice. */
export function documentKindFromGreenInvoiceType(type) {
    const n = Number(type);
    if (n === 320)
        return 'tax_invoice_receipt';
    if (n === 400)
        return 'receipt';
    if (n === 330)
        return 'credit_note';
    return null;
}
/**
 * Takbull DocumentType: 320 tax invoice-receipt, 400 receipt; credits 330 / 355
 * (tax invoice credit) and 401 (receipt credit). Anything else: unknown.
 */
export function documentKindFromTakbullType(type) {
    const n = Number(type);
    if (n === 320)
        return 'tax_invoice_receipt';
    if (n === 400)
        return 'receipt';
    if (n === 330 || n === 355 || n === 401)
        return 'credit_note';
    return null;
}
/**
 * The word for the document that was ACTUALLY issued (payments.issued_document_kind). Never
 * guessed from the studio's settings or business status: those can differ from what the provider
 * issued. Unknown, and credit notes (a receipt credit and a tax invoice credit share one kind),
 * get the neutral word.
 */
export function documentWordFor(kind) {
    if (kind === 'receipt')
        return 'receipt';
    if (kind === 'tax_invoice_receipt')
        return 'invoice_receipt';
    return 'document';
}
