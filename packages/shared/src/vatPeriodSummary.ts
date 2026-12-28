import { paymentDocumentStatus, type PaymentDocumentFacts } from './paymentDocuments.js';
import { vatSplitFromDocument } from './vat.js';

/** Statuses that mean money moved; pending / failed rows are left out (accountant export, VAT card). */
export const ACCOUNTANT_EXPORT_STATUSES = ['succeeded', 'partially_refunded', 'refunded', 'disputed'];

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
export function summariseVatPeriod(
  rows: ReadonlyArray<
    PaymentDocumentFacts & { total_amount_minor: number; paid_at?: string | null; created_at: string }
  >,
  tenant: { invoicing_provider?: string | null } | null | undefined,
): VatPeriodSummary {
  const s: VatPeriodSummary = {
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
    if (total < 0) s.refundsMinor += total;
    const doc = paymentDocumentStatus(row, tenant);
    if (!doc.issued) {
      s.withoutDocumentMinor += total;
      s.withoutDocumentCount += 1;
      continue;
    }
    if (doc.kind === 'receipt') {
      s.receiptsMinor += total;
    } else if (doc.kind === 'tax_invoice_receipt' || doc.kind === 'credit_note') {
      const split = vatSplitFromDocument(total, doc.kind, row.paid_at ?? row.created_at);
      s.vatDocumentsGrossMinor += total;
      s.pretaxMinor += split.pretaxMinor ?? 0;
      s.vatMinor += split.vatMinor ?? 0;
    } else {
      s.unknownTypeMinor += total;
    }
  }
  return s;
}

