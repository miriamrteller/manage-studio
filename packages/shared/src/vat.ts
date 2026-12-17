import type { IssuedDocumentKind } from './documentKind.js';

/**
 * Israeli VAT rate on a date (YYYY-MM-DD or ISO timestamp).
 * [[ACCOUNTANT: confirm]] 17% until 31.12.2024, 18% from 1.1.2025.
 */
export function israelVatRateOn(date: string | null | undefined): number {
  const day = (date ?? '').slice(0, 10);
  if (day && day < '2025-01-01') return 0.17;
  return 0.18;
}

export interface VatSplit {
  /** Null when the document type is unknown: the provider's document has the split. */
  pretaxMinor: number | null;
  vatMinor: number | null;
  totalMinor: number;
  /** VAT rate used, or null when not split. */
  vatRate: number | null;
}

/**
 * Split a gross amount by the document issued:
 * - tax invoice-receipt / credit note: VAT included in the gross at the rate on the payment date;
 * - receipt: no VAT (pretax = total);
 * - unknown / no document: gross only.
 *
 * The provider's own document is the legal record; its rounding can differ by one agora.
 * [[ACCOUNTANT: confirm]] that a credit note carries VAT at the original rate.
 */
export function vatSplitFromDocument(
  totalMinor: number,
  kind: IssuedDocumentKind | null | undefined,
  date: string | null | undefined,
): VatSplit {
  if (kind === 'receipt') {
    return { pretaxMinor: totalMinor, vatMinor: 0, totalMinor, vatRate: 0 };
  }
  if (kind === 'tax_invoice_receipt' || kind === 'credit_note') {
    const rate = israelVatRateOn(date);
    const pretax = Math.round(totalMinor / (1 + rate));
    return { pretaxMinor: pretax, vatMinor: totalMinor - pretax, totalMinor, vatRate: rate };
  }
  return { pretaxMinor: null, vatMinor: null, totalMinor, vatRate: null };
}
