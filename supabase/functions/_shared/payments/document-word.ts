/**
 * One rule for naming a payment's document in every email (studio and client): the type the
 * provider ACTUALLY issued (payments.issued_document_kind) wins. Only when that is not recorded
 * does the studio's own document-type setting decide; when neither is known, the neutral word.
 */
import { documentWordFor, type DocumentWord } from "../email-dist/documentKind.js";

export type ClientDocumentKind = "receipt" | "invoice_receipt";

/**
 * The document the studio's invoicing provider is set to issue: YPay and Green Invoice issue
 * the type set in Settings (tenants.ypay_document_type: 108 receipt / 109 invoice-receipt;
 * tenants.green_invoice_document_type: 400 receipt / 320 invoice-receipt; Takbull 400 / 320).
 * Other providers decide from the owner's own account, so null.
 */
export function clientDocumentKind(
  tenant:
    | {
      invoicing_provider?: unknown;
      ypay_document_type?: unknown;
      green_invoice_document_type?: unknown;
      takbull_document_type?: unknown;
    }
    | null
    | undefined,
): ClientDocumentKind | null {
  if (tenant?.invoicing_provider === "ypay") {
    return Number(tenant.ypay_document_type) === 108 ? "receipt" : "invoice_receipt";
  }
  if (tenant?.invoicing_provider === "green_invoice") {
    return Number(tenant.green_invoice_document_type) === 400 ? "receipt" : "invoice_receipt";
  }
  if (tenant?.invoicing_provider === "takbull") {
    return Number(tenant.takbull_document_type) === 400 ? "receipt" : "invoice_receipt";
  }
  return null;
}

/** The tenant columns paymentDocumentWord reads. */
export const DOCUMENT_SETTING_COLUMNS =
  "invoicing_provider, ypay_document_type, green_invoice_document_type, takbull_document_type";

export function paymentDocumentWord(
  issuedKind: string | null | undefined,
  tenant: Parameters<typeof clientDocumentKind>[0],
): DocumentWord {
  if (issuedKind) return documentWordFor(issuedKind);
  return clientDocumentKind(tenant) ?? "document";
}
