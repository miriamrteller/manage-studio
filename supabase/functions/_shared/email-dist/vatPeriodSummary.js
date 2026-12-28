/* @ts-self-types="./vatPeriodSummary.d.ts" */
import { paymentDocumentStatus } from './paymentDocuments.js';
import { vatSplitFromDocument } from './vat.js';
/** Statuses that mean money moved; pending / failed rows are left out (accountant export, VAT card). */
export const ACCOUNTANT_EXPORT_STATUSES = ['succeeded', 'partially_refunded', 'refunded', 'disputed'];
/**
 * VAT-period figures from the documents issued. [[ACCOUNTANT: confirm]] this is a helper
 * for the accountant, not a VAT return.
 */
export function summariseVatPeriod(rows, tenant) {
    const s = {
        grossMinor: 0,
        vatDocumentsGrossMinor: 0,
        pretaxMinor: 0,
        vatMinor: 0,
        receiptsMinor: 0,
        unknownTypeMinor: 0,
        refundsMinor: 0,
        withoutDocumentMinor: 0,
        withoutDocumentCount: 0,
    };
    for (const row of rows) {
        const total = row.total_amount_minor;
        s.grossMinor += total;
        if (total < 0)
            s.refundsMinor += total;
        const doc = paymentDocumentStatus(row, tenant);
        if (!doc.issued) {
            s.withoutDocumentMinor += total;
            s.withoutDocumentCount += 1;
            continue;
        }
        if (doc.kind === 'receipt') {
            s.receiptsMinor += total;
        }
        else if (doc.kind === 'tax_invoice_receipt' || doc.kind === 'credit_note') {
            const split = vatSplitFromDocument(total, doc.kind, row.paid_at ?? row.created_at);
            s.vatDocumentsGrossMinor += total;
            s.pretaxMinor += split.pretaxMinor ?? 0;
            s.vatMinor += split.vatMinor ?? 0;
        }
        else {
            s.unknownTypeMinor += total;
        }
    }
    return s;
}
