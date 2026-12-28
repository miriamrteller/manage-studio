import { type PaymentDocumentFacts } from './paymentDocuments.js';
/** Statuses that mean money moved; pending / failed rows are left out (accountant export, VAT card). */
export declare const ACCOUNTANT_EXPORT_STATUSES: string[];
export interface VatPeriodSummary {
    /** Everything received in the period, refunds subtracted. */
    grossMinor: number;
    /** Covered by tax invoice-receipts and credit documents: VAT included. */
    vatDocumentsGrossMinor: number;
    pretaxMinor: number;
    vatMinor: number;
    /** Covered by receipts: no VAT on the document. */
    receiptsMinor: number;
    /** Documents whose type the provider didn't tell us. */
    unknownTypeMinor: number;
    /** Refunds (negative), included in the totals above by their document. */
    refundsMinor: number;
    /** Payments with no document: their gross and how many. */
    withoutDocumentMinor: number;
    withoutDocumentCount: number;
}
/**
 * VAT-period figures from the documents issued. [[ACCOUNTANT: confirm]] this is a helper
 * for the accountant, not a VAT return.
 */
export declare function summariseVatPeriod(rows: ReadonlyArray<PaymentDocumentFacts & {
    total_amount_minor: number;
    paid_at?: string | null;
    created_at: string;
}>, tenant: {
    invoicing_provider?: string | null;
} | null | undefined): VatPeriodSummary;
//# sourceMappingURL=vatPeriodSummary.d.ts.map