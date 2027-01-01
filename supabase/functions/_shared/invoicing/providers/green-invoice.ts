import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import { z } from "npm:zod@4.6.7";
import { refreshInvoicingToken } from "../refresh-token.ts";
import type {
  AuthHealthResult,
  CanonicalDocumentInput,
  ExternalDocumentResult,
  InvoicingProvider,
} from "../types.ts";
import { InvoicingProviderError } from "../types.ts";
import { giDocumentType, giPaymentRows } from "./green-invoice-document.ts";
import { documentKindFromGreenInvoiceType } from "../../email-dist/documentKind.js";
import { copy } from "../../email-dist/i18n/copy.js";
import { minorToMajor } from "../../email-dist/money.js";
import { isManualPaymentMethod } from "../../email-dist/paymentMethods.js";
import { invoicingOutcomeUnknown } from "../../email-dist/paymentReceipt.js";

/** Every call to Green Invoice. */
const GREEN_INVOICE_TIMEOUT_MS = 20_000;

const TokenResponseSchema = z.object({
  token: z.string(),
  expires: z.number().optional(),
});

const DocumentResponseSchema = z.object({
  id: z.string(),
  number: z.union([z.string(), z.number()]),
  url: z.object({ origin: z.string(), href: z.string() }).optional(),
  urlOrigin: z.string().optional(),
});

function apiBase(): string {
  return Deno.env.get("GREEN_INVOICE_API_BASE") ?? "https://api.greeninvoice.co.il/api/v1";
}

/**
 * Pure: who Green Invoice emails the document to. An address on the document is an address it
 * is sent to, so it goes only on documents the app doesn't email itself (card payments and
 * refunds). The receipt for money recorded by hand is emailed by the app, when the studio sends
 * it; and a client with "No receipts sent, and no sign-in" is never emailed.
 */
export function greenInvoiceEmails(
  input: Pick<CanonicalDocumentInput, "payer" | "paymentMethod" | "documentKind">,
): string[] {
  const email = input.payer.email?.trim();
  const appSendsIt = input.documentKind === "sale" && isManualPaymentMethod(input.paymentMethod);
  if (!email || input.payer.noReceipts || appSendsIt) return [];
  return [email];
}

export class GreenInvoiceProvider implements InvoicingProvider {
  readonly slug = "green_invoice";

  async authenticate(service: SupabaseClient, tenantId: string): Promise<void> {
    await refreshInvoicingToken(service, tenantId, this);
  }

  async issueDocument(
    service: SupabaseClient,
    input: CanonicalDocumentInput,
  ): Promise<ExternalDocumentResult> {
    const token = await refreshInvoicingToken(service, input.tenantId, this);
    const base = apiBase();
    // Fixed when queued; else the studio's current type.
    let saleType: number | null | undefined;
    if (input.saleDocumentKind) {
      saleType = input.saleDocumentKind === "receipt" ? 400 : 320;
    } else {
      const { data: tenant, error: tenantError } = await service
        .from("tenants")
        .select("green_invoice_document_type")
        .eq("id", input.tenantId)
        .maybeSingle();
      if (tenantError) throw new InvoicingProviderError(`Tenant lookup failed: ${tenantError.message}`, { retryable: true });
      saleType = tenant?.green_invoice_document_type as number | null | undefined;
    }
    const type = giDocumentType(input.documentKind, saleType);

    const body: Record<string, unknown> = {
      type,
      lang: input.language,
      currency: input.currency,
      vatType: 0,
      income: [
        {
          description: input.description?.trim() || copy(input.language, input.documentKind === "refund" ? "receipt_line.refund" : "receipt_line.payment"),
          quantity: 1,
          price: minorToMajor(input.totalAmountMinor),
          vatType: 0,
        },
      ],
      client: {
        name: input.payer.name,
        emails: greenInvoiceEmails(input),
        ...(input.buyer?.businessTaxId
          ? { taxId: input.buyer.businessTaxId, add: true, self: false }
          : {}),
      },
    };

    const payment = giPaymentRows(input);
    if (payment.length > 0) body.payment = payment;

    if (input.documentKind === "refund" && input.originalExternalDocumentId) {
      body.linkedDocumentIds = [input.originalExternalDocumentId];
    }

    // No clear answer (no answer in time, a lost connection, a gateway time-out, an answer we
    // can't read): the document may have been made. Never tried again on its own, which could
    // number a second legal document; the studio checks once (InvoicingProviderError.outcomeUnknown).
    let res: Response;
    try {
      res = await fetch(`${base}/documents`, {
        signal: AbortSignal.timeout(GREEN_INVOICE_TIMEOUT_MS),
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
      });
    } catch (err) {
      throw new InvoicingProviderError(`GI documents: no clear answer (${err instanceof Error ? err.name : "no answer"})`, {
        retryable: false,
        outcomeUnknown: true,
      });
    }
    // A 4xx is a clear refusal; any other answer that isn't a success (500, 502, 503, 504...) may
    // have made it, so it is never made again by itself (the shared rule, #1443).
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      const outcomeUnknown = invoicingOutcomeUnknown({ httpStatus: res.status });
      throw new InvoicingProviderError(`GI documents ${res.status}: ${outcomeUnknown ? "no clear answer " : ""}${text.slice(0, 200)}`.trim(), {
        retryable: false,
        outcomeUnknown,
      });
    }

    // A success we can't read: the document was most likely made.
    const parsed = DocumentResponseSchema.safeParse(await res.json().catch(() => null));
    if (!parsed.success) {
      throw new InvoicingProviderError("GI documents: invalid response shape", {
        retryable: false,
        outcomeUnknown: true,
      });
    }

    const doc = parsed.data;
    const href = doc.url?.href ?? doc.urlOrigin ?? `${base}/documents/${doc.id}`;
    return {
      externalDocumentId: doc.id,
      externalDocumentNumber: String(doc.number),
      documentUrl: href,
      documentKind: documentKindFromGreenInvoiceType(body.type as number),
    };
  }

  async checkAuthHealth(
    service: SupabaseClient,
    tenantId: string,
  ): Promise<AuthHealthResult> {
    try {
      await refreshInvoicingToken(service, tenantId, this);
      const { data, error } = await service
        .from("tenants")
        .select("invoicing_auth_valid_until")
        .eq("id", tenantId)
        .single();
      // The connection works (the token came back); only its end date couldn't be read.
      if (error) console.error("[green-invoice] connection date read failed:", { tenantId, message: error.message });
      return {
        valid: true,
        validUntil: (data?.invoicing_auth_valid_until as string | null) ?? undefined,
      };
    } catch (err) {
      return {
        valid: false,
        message: err instanceof Error ? err.message : "Auth check failed",
      };
    }
  }

  /** Exchange API key + secret for bearer token (used by refreshInvoicingToken). */
  async fetchToken(service: SupabaseClient, tenantId: string): Promise<{ token: string; expiresAt: string }> {
    const { data: creds, error } = await service.rpc("get_tenant_invoicing_credentials", {
      p_tenant_id: tenantId,
    });
    if (error || !creds?.[0]) {
      throw new InvoicingProviderError("Invoicing credentials not configured", {
        retryable: false,
      });
    }
    const row = creds[0] as {
      invoicing_api_key: string | null;
      invoicing_secret: string | null;
    };
    if (!row.invoicing_api_key || !row.invoicing_secret) {
      throw new InvoicingProviderError("Invoicing API key or secret missing", {
        retryable: false,
      });
    }

    const res = await fetch(`${apiBase()}/account/token`, {
      // No answer in time throws, and the queue tries again later: asking for a key makes nothing.
      signal: AbortSignal.timeout(GREEN_INVOICE_TIMEOUT_MS),
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: row.invoicing_api_key, secret: row.invoicing_secret }),
    });

    if (!res.ok) {
      const text = await res.text();
      throw new InvoicingProviderError(`GI token ${res.status}: ${text}`, {
        retryable: res.status >= 500,
      });
    }

    const parsed = TokenResponseSchema.safeParse(await res.json());
    if (!parsed.success) {
      throw new InvoicingProviderError("GI token: invalid response shape", { retryable: false });
    }

    const expiresMs = parsed.data.expires
      ? parsed.data.expires * 1000
      : Date.now() + 3600 * 1000;
    return {
      token: parsed.data.token,
      expiresAt: new Date(expiresMs).toISOString(),
    };
  }
}
