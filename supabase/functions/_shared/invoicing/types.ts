import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import type { IssuedDocumentKind } from "../email-dist/documentKind.js";
import type { Language } from "../email-dist/i18n/languages.js";

// Written once in packages/shared/src/documentRoute.ts.
import type { DocumentKind } from "../email-dist/documentRoute.js";
import type { PaymentMethod } from "../email-dist/paymentMethods.js";
export type { DocumentKind };
/** The two sale documents: a receipt, or a tax invoice-receipt. */
export type SaleDocumentKind = "receipt" | "tax_invoice_receipt";

export interface CanonicalDocumentInput {
  tenantId: string;
  paymentId: string;
  documentKind: DocumentKind;
  language: Language;
  currency: string;
  pretaxAmountMinor: number;
  vatAmountMinor: number;
  totalAmountMinor: number;
  vatRate: number;
  payer: {
    name: string;
    email?: string;
    /**
     * The service must not email them: the studio ticked "No receipts sent, and no sign-in, for this client", or
     * made this receipt to send itself ("Email to client" unticked, Make receipt).
     */
    noReceipts?: boolean;
    /** The client's address and phone, on the document under their name. */
    address?: string | null;
    phone?: string | null;
  };
  buyer?: { businessTaxId?: string; businessName?: string };
  originalExternalDocumentId?: string;
  /**
   * The document fixed when this was queued (document_queue.sale_document_kind): the sale document
   * for a sale; for a refund, the kind of the document it credits. Unset: the studio's current type.
   */
  saleDocumentKind?: SaleDocumentKind | null;
  /**
   * How the money was received (payments.payment_method). Standalone issuers
   * that document offline money (YPay /document) need it; bundled providers
   * ignore it because the charge itself carries the method.
   */
  paymentMethod?: PaymentMethod | null;
  /** PayPal only: the reference the studio typed when recording it (payments.payer_reference). */
  payerReference?: string | null;
  /** 'other' only: the studio's own way it was paid by, such as "Zelle" (payments.payment_method_name). */
  paymentMethodName?: string | null;
  /** When the money was received (payments.paid_at); the document is dated by it. */
  paidAt?: string | null;
  /** Free-text line description (payments.description), e.g. "Deposit — manual bank_transfer". */
  description?: string | null;
}

export interface ExternalDocumentResult {
  externalDocumentId: string;
  externalDocumentNumber: string;
  documentUrl: string;
  /** Which document the provider issued, when we know it (payments.issued_document_kind). */
  documentKind?: IssuedDocumentKind | null;
}

export interface AuthHealthResult {
  valid: boolean;
  validUntil?: string;
  message?: string;
}

export interface InvoicingProvider {
  readonly slug: string;
  authenticate(service: SupabaseClient, tenantId: string): Promise<void>;
  issueDocument(
    service: SupabaseClient,
    input: CanonicalDocumentInput,
  ): Promise<ExternalDocumentResult>;
  checkAuthHealth?(
    service: SupabaseClient,
    tenantId: string,
  ): Promise<AuthHealthResult>;
}

export class InvoicingProviderError extends Error {
  readonly retryable: boolean;
  /**
   * The service didn't answer clearly (timed out, connection dropped, gateway timeout), so it may
   * have made the document. The queue never retries it on its own: a second try could number a
   * second legal document. The studio checks once instead (owner, 24 Dec 2026).
   */
  readonly outcomeUnknown: boolean;

  constructor(message: string, options: { retryable: boolean; outcomeUnknown?: boolean }) {
    super(message);
    this.name = "InvoicingProviderError";
    this.retryable = options.retryable;
    this.outcomeUnknown = options.outcomeUnknown ?? false;
  }
}
