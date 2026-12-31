/**
 * Which tax document OpalSwift asks the studio's invoicing service for, for one payment.
 * Written once here: the Edge Functions (enqueue-document) and the app (which payments can get a
 * receipt, which manual methods are offered) both read it.
 */
export type DocumentKind = 'sale' | 'refund';
/** Invoicing services that only issue a document together with their own card charge. */
export declare const BUNDLED_ONLY_INVOICING: readonly ["grow", "icount", "invoice4u"];
/**
 * Unfinished invoicing services: their document call is not built yet (live API access
 * pending), so no document of any kind can come from OpalSwift. Recorded as not issued
 * instead of failing in the queue (payments audit follow-up).
 */
export declare const NO_DOCUMENTS_YET_INVOICING: readonly ["tranzila", "yesh"];
/**
 * A refund not issued because the document it credits isn't known (document_queue.last_error
 * starts with this). The studio is told so, in its own words, on Finance and in the refund dialog.
 */
export declare const REFUND_ORIGINAL_UNKNOWN = "refund_original_unknown";
export declare function isRefundOriginalUnknown(lastError: string | null | undefined): boolean;
export type DocumentRoute = {
    route: 'queue';
} | {
    route: 'skip_no_documents';
}
/** The provider issues it with its own charge; it arrives on the provider's notice. */
 | {
    route: 'skip_issued_with_charge';
}
/** The provider has no standalone documents: record it as not issued (no retries, no alert). */
 | {
    route: 'not_issued';
    reason: string;
};
/**
 * Pure: what to do with a document for this payment. Grow, iCount and Invoice4U have no
 * standalone document API, so a cash / bank-transfer payment, another provider's payment or a
 * refund can never get a document from them (payments audit P2 #12).
 */
export declare function documentRouteFor(input: {
    invoicingProvider: string | null | undefined;
    paymentProvider: string | null | undefined;
    documentKind: DocumentKind;
    /** tenants.green_invoice_document_type: 400 receipt, 320 tax invoice-receipt. */
    greenInvoiceDocumentType?: number | string | null;
}): DocumentRoute;
//# sourceMappingURL=documentRoute.d.ts.map