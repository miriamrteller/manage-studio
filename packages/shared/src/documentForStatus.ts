/**
 * Which document a studio issues for a sale, from its business status alone (owner, 31 Dec 2026:
 * "if all morshe needs the same document, there is no reason for the user to change more than
 * 'morshe'", and the same for patur). The studio sets one thing, its business status in
 * Settings > Legal documents, and every invoicing service's document type follows it.
 *
 * Held in the database by private.document_types_follow_business_status (migration
 * 20261231105527), which sets tenants.ypay_document_type, green_invoice_document_type and
 * takbull_document_type on every save. This file is the same rule for the screens;
 * document-for-status.test.ts checks the two agree. Documents already issued never change:
 * they keep payments.issued_document_kind. [[ACCOUNTANT: confirm]] the mapping (item A1 of the lawyer list).
 */
import type { IssuedDocumentKind } from './documentKind.js';

export const BUSINESS_STATUSES = ['not_registered', 'osek_patur', 'osek_murshe', 'company'] as const;
export type BusinessStatus = (typeof BUSINESS_STATUSES)[number];

/** Exempt dealers and studios not yet registered issue a receipt (they charge no VAT). */
export const RECEIPT_STATUSES: readonly BusinessStatus[] = ['not_registered', 'osek_patur'];
/** Licensed dealers and companies issue a tax invoice-receipt. */
export const TAX_INVOICE_STATUSES: readonly BusinessStatus[] = ['osek_murshe', 'company'];

/** Null when no business status is set yet: the stored document type is left as it is. */
export function saleDocumentForStatus(
  status: string | null | undefined,
): Extract<IssuedDocumentKind, 'receipt' | 'tax_invoice_receipt'> | null {
  if ((RECEIPT_STATUSES as readonly string[]).includes(status ?? '')) return 'receipt';
  if ((TAX_INVOICE_STATUSES as readonly string[]).includes(status ?? '')) return 'tax_invoice_receipt';
  return null;
}

/** Each service's code for the two documents. */
export const SALE_DOCUMENT_CODES = {
  ypay: { receipt: 108, tax_invoice_receipt: 109 },
  green_invoice: { receipt: 400, tax_invoice_receipt: 320 },
  takbull: { receipt: 400, tax_invoice_receipt: 320 },
} as const;
