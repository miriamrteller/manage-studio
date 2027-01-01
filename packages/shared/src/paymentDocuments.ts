import type { IssuedDocumentKind } from './documentKind.js';

/**
 * document_queue.last_error when the studio told us a document (a receipt or a refund's credit
 * document) is in their invoicing service after it didn't answer in time ("It's there").
 * Nothing is issued again for that payment.
 */
export const RECEIPT_FOUND_IN_PROVIDER = 'studio_found_it_in_invoicing_service';

/** The one rule for "the studio found it in their invoicing service", for sales and refunds alike. */
export function isFoundInProvider(row: { status: string; last_error?: string | null } | null | undefined): boolean {
  return row?.status === 'not_issued' && row.last_error === RECEIPT_FOUND_IN_PROVIDER;
}

/**
 * Per-payment tax document facts for the payments log and the accountant export.
 *
 * Owner rule: VAT is shown from the document actually issued, never from business
 * status. A studio that changes status mid-year needs nothing special: each payment
 * follows its own document.
 */

/** Why a payment has no tax document. */
export type NoDocumentReason =
  /** Not paid (pending / failed): nothing to document. */
  | 'not_paid'
  /** Queued, the invoicing service hasn't answered yet. */
  | 'pending'
  /** The invoicing service refused or gave up; an admin was alerted. */
  | 'failed'
  /** The studio's invoicing service can't issue a standalone document for this money. */
  | 'not_issued'
  /** The studio found the document in their invoicing service (it was made there). */
  | 'made_in_provider'
  /** The studio doesn't issue documents through OpalSwift (invoicing: none). */
  | 'no_invoicing'
  /** YPay has no credit-document API: the refund document is made in YPay itself. */
  | 'refund_in_provider'
  /** Paid, but no document and no queue row yet (the missing-documents check follows up). */
  | 'missing';

export type PaymentDocumentStatus =
  | {
      issued: true;
      /** Null when the provider issued it without telling us the type. */
      kind: IssuedDocumentKind | null;
      number: string | null;
      url: string | null;
    }
  | { issued: false; reason: NoDocumentReason };

/**
 * The payment facts this rule reads. Written out here (not picked from the zod
 * PaymentLogRow) so Edge Functions can use the rule without loading zod.
 */
export interface PaymentDocumentFacts {
  status: string;
  charge_type: string;
  provider: string;
  external_document_id?: string | null;
  external_document_number?: string | null;
  invoice_url?: string | null;
  issued_document_kind?: IssuedDocumentKind | null;
  document_queue?: ReadonlyArray<{ status: string; document_kind?: string; created_at: string; last_error?: string | null }>;
}

export function paymentDocumentStatus(
  row: PaymentDocumentFacts,
  tenant: { invoicing_provider?: string | null } | null | undefined,
): PaymentDocumentStatus {
  if (row.external_document_id || row.external_document_number) {
    return {
      issued: true,
      kind: row.issued_document_kind ?? null,
      number: row.external_document_number ?? null,
      url: row.invoice_url ?? null,
    };
  }

  if (row.status === 'pending' || row.status === 'failed') {
    return { issued: false, reason: 'not_paid' };
  }

  const latest = [...(row.document_queue ?? [])].sort((a, b) =>
    b.created_at.localeCompare(a.created_at),
  )[0];
  if (latest) {
    if (latest.status === 'pending' || latest.status === 'processing') return { issued: false, reason: 'pending' };
    if (latest.status === 'dead') return { issued: false, reason: 'failed' };
    if (isFoundInProvider(latest)) return { issued: false, reason: 'made_in_provider' };
    if (latest.status === 'not_issued') return { issued: false, reason: 'not_issued' };
  }

  if (!tenant?.invoicing_provider || tenant.invoicing_provider === 'none') {
    return { issued: false, reason: 'no_invoicing' };
  }
  if (row.charge_type === 'refund' && row.provider === 'ypay') {
    return { issued: false, reason: 'refund_in_provider' };
  }
  return { issued: false, reason: 'missing' };
}
