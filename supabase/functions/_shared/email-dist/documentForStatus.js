/* @ts-self-types="./documentForStatus.d.ts" */
export const BUSINESS_STATUSES = ['not_registered', 'osek_patur', 'osek_murshe', 'company'];
/** Exempt dealers and studios not yet registered issue a receipt (they charge no VAT). */
export const RECEIPT_STATUSES = ['not_registered', 'osek_patur'];
/** Licensed dealers and companies issue a tax invoice-receipt. */
export const TAX_INVOICE_STATUSES = ['osek_murshe', 'company'];
/** Null when no business status is set yet: the stored document type is left as it is. */
export function saleDocumentForStatus(status) {
    if (RECEIPT_STATUSES.includes(status ?? ''))
        return 'receipt';
    if (TAX_INVOICE_STATUSES.includes(status ?? ''))
        return 'tax_invoice_receipt';
    return null;
}
/** Each service's code for the two documents. */
export const SALE_DOCUMENT_CODES = {
    ypay: { receipt: 108, tax_invoice_receipt: 109 },
    green_invoice: { receipt: 400, tax_invoice_receipt: 320 },
    takbull: { receipt: 400, tax_invoice_receipt: 320 },
};
