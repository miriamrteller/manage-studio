/**
 * Which tax document OpalSwift asks the studio's invoicing service for, for one payment.
 * Written once here: the Edge Functions (enqueue-document) and the app (which payments can get a
 * receipt, which manual methods are offered) both read it.
 */
export type DocumentKind = 'sale' | 'refund';

/** Invoicing services that only issue a document together with their own card charge. */
export const BUNDLED_ONLY_INVOICING = ['grow', 'icount', 'invoice4u'] as const;

/**
 * Unfinished invoicing services: their document call is not built yet (live API access
 * pending), so no document of any kind can come from OpalSwift. Recorded as not issued
 * instead of failing in the queue (payments audit follow-up).
 */
export const NO_DOCUMENTS_YET_INVOICING = ['tranzila', 'yesh'] as const;

/**
 * A refund not issued because the document it credits isn't known (document_queue.last_error
 * starts with this). The studio is told so, in its own words, on Finance and in the refund dialog.
 */
export const REFUND_ORIGINAL_UNKNOWN = 'refund_original_unknown';

export function isRefundOriginalUnknown(lastError: string | null | undefined): boolean {
  return (lastError ?? '').startsWith(REFUND_ORIGINAL_UNKNOWN);
}

export type DocumentRoute =
  | { route: 'queue' }
  | { route: 'skip_no_documents' }
  /** The provider issues it with its own charge; it arrives on the provider's notice. */
  | { route: 'skip_issued_with_charge' }
  /** The provider has no standalone documents: record it as not issued (no retries, no alert). */
  | { route: 'not_issued'; reason: string };

/**
 * Pure: what to do with a document for this payment. Grow, iCount and Invoice4U have no
 * standalone document API, so a cash / bank-transfer payment, another provider's payment or a
 * refund can never get a document from them (payments audit P2 #12).
 */
export function documentRouteFor(input: {
  invoicingProvider: string | null | undefined;
  paymentProvider: string | null | undefined;
  documentKind: DocumentKind;
  /** tenants.green_invoice_document_type: 400 receipt, 320 tax invoice-receipt. */
  greenInvoiceDocumentType?: number | string | null;
}): DocumentRoute {
  const invoicing = input.invoicingProvider ?? '';
  if (invoicing === 'none') return { route: 'skip_no_documents' };
  // A credit invoice (330) only offsets a tax invoice. A studio issuing receipts (400) records
  // the refund in Green Invoice itself. [[ACCOUNTANT: confirm]]
  if (
    invoicing === 'green_invoice' && input.documentKind === 'refund' &&
    Number(input.greenInvoiceDocumentType) === 400
  ) {
    return {
      route: 'not_issued',
      reason: 'Green Invoice issues receipts for this studio, so no credit invoice is issued; record the refund in Green Invoice',
    };
  }
  // Takbull issues the document with its own card charge, and with a refund made through it
  // (process-refund queues nothing then). A refund of a Takbull card payment recorded by hand
  // is money Takbull didn't move, and its standalone documents are for cash, transfer or Bit.
  if (invoicing === 'takbull' && input.paymentProvider === 'takbull') {
    if (input.documentKind === 'sale') return { route: 'skip_issued_with_charge' };
    return {
      route: 'not_issued',
      reason: 'This refund of a Takbull card payment was recorded by hand; issue the credit document in Takbull',
    };
  }
  if ((NO_DOCUMENTS_YET_INVOICING as readonly string[]).includes(invoicing)) {
    return {
      route: 'not_issued',
      reason: `${invoicing} documents can't be issued from OpalSwift yet; issue this document in ${invoicing}`,
    };
  }
  if (!(BUNDLED_ONLY_INVOICING as readonly string[]).includes(invoicing)) return { route: 'queue' };
  if (input.documentKind === 'sale' && input.paymentProvider === invoicing) {
    return { route: 'skip_issued_with_charge' };
  }
  return {
    route: 'not_issued',
    reason: input.documentKind === 'refund'
      ? `${invoicing} cannot issue a refund document from OpalSwift; issue the credit document in ${invoicing}`
      : `${invoicing} only issues documents with its own card payments; issue this receipt yourself, ` +
        `or use Green Invoice or YPay for cash receipts`,
  };
}
