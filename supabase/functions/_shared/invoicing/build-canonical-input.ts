import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import type { CanonicalDocumentInput, DocumentKind } from "./types.ts";
import { InvoicingProviderError } from "./types.ts";
import { type Language, languageOf } from "../email-dist/i18n/languages.js";
import { getsNoReceipts } from "../no-receipts.ts";
import { studioWordsOf } from "../email-dist/config/studio-words.js";
import { paymentCommentFacts, receiptComment, receiptWorkOf, typedWhatFor } from "../email-dist/receiptComment.js";
import { isImportedPayment } from "../email-dist/importedReceipts.js";

interface BuildParams {
  paymentId: string;
  documentKind: DocumentKind;
}

interface PaymentRow {
  id: string;
  tenant_id: string;
  person_id: string | null;
  billing_account_id: string | null;
  engagement_id: string | null;
  pretax_amount_minor: number;
  vat_amount_minor: number;
  total_amount_minor: number;
  currency: string;
  vat_rate: number;
  refunds_payment_id: string | null;
  payment_method: string | null;
  payer_reference: string | null;
  payment_method_name: string | null;
  paid_at: string | null;
  description: string | null;
  offering_id: string | null;
  job_payment_request_id: string | null;
  paid_for_period: string | null;
  provider_payment_ref: string | null;
  /** Name for the document when it isn't the client's (imported payments). */
  document_name: string | null;
  /** What the receipt says it is for, when the studio changed the wording it starts with. */
  document_comment: string | null;
  /** False: the studio sends this receipt itself. */
  document_send_after_issue: boolean | null;
}

function parsePaymentMethod(value: string | null): CanonicalDocumentInput["paymentMethod"] {
  switch (value) {
    case "card":
    case "cash":
    case "bank_transfer":
    case "bit":
    case "paypal":
    case "other":
      return value;
    default:
      return null;
  }
}

/**
 * What the receipt says it is for (owner, 29 Dec 2026): what was paid for and the day the money came
 * in, from what is known about the payment. Never a code, and never the words OpalSwift writes on a
 * payment for itself. One rule for every invoicing service (receiptComment). What the studio wrote
 * in the comment box wins.
 */
async function saleComment(
  service: SupabaseClient,
  row: PaymentRow,
  tenant: Record<string, unknown>,
  language: Language,
): Promise<string> {
  const own = row.document_comment?.trim();
  if (own) return own;
  const one = async (table: string, columns: string, column: string, value: string | null) => {
    if (!value) return null;
    const { data } = await service.from(table).select(columns).eq("tenant_id", row.tenant_id).eq(column, value).limit(1).maybeSingle();
    return data as Record<string, unknown> | null;
  };
  const imported = isImportedPayment(row);
  const [engagement, request, sheetRow] = await Promise.all([
    row.offering_id ? null : one("engagements", "offering_id", "id", row.engagement_id),
    row.job_payment_request_id
      ? one("job_payment_requests", "label", "id", row.job_payment_request_id)
      : one("job_payment_requests", "label", "payment_id", row.id),
    imported ? one("imported_income", "extra", "payment_id", row.id) : null,
  ]);
  const offering = await one("offerings", "name", "id", row.offering_id ?? (engagement?.offering_id as string | null | undefined) ?? null);
  return receiptComment(
    paymentCommentFacts({
      ...row,
      imported,
      offeringName: offering?.name as string | null | undefined,
      requestLabel: request?.label as string | null | undefined,
      extra: sheetRow?.extra,
    }, language),
    {
      words: studioWordsOf(tenant),
      work: receiptWorkOf({
        projects: tenant.payment_flow !== "recurring",
        appointments: tenant.client_booking === true,
        classes: tenant.teaches_classes === true,
      }),
    },
    language,
  );
}

export async function buildCanonicalDocumentInput(
  service: SupabaseClient,
  params: BuildParams,
): Promise<CanonicalDocumentInput> {
  const { data: payment, error: paymentError } = await service
    .from("payments")
    .select(
      "id, tenant_id, person_id, billing_account_id, engagement_id, pretax_amount_minor, vat_amount_minor, total_amount_minor, currency, vat_rate, refunds_payment_id, payment_method, payer_reference, payment_method_name, paid_at, description, offering_id, job_payment_request_id, paid_for_period, provider_payment_ref, document_name, document_comment, document_send_after_issue",
    )
    .eq("id", params.paymentId)
    .single();

  if (paymentError || !payment) {
    throw new InvoicingProviderError(`Payment not found: ${params.paymentId}`, {
      retryable: false,
    });
  }

  const row = payment as PaymentRow;
  let billingAccountId = row.billing_account_id;

  if (!billingAccountId && row.engagement_id) {
    const { data: engagement } = await service
      .from("engagements")
      .select("billing_account_id")
      .eq("id", row.engagement_id)
      .maybeSingle();
    billingAccountId = (engagement?.billing_account_id as string | null) ?? null;
  }

  let buyer: CanonicalDocumentInput["buyer"];
  if (billingAccountId) {
    const { data: billingAccount } = await service
      .from("billing_accounts")
      .select("business_tax_id, business_name")
      .eq("id", billingAccountId)
      .maybeSingle();
    if (billingAccount?.business_tax_id || billingAccount?.business_name) {
      buyer = {
        businessTaxId: (billingAccount.business_tax_id as string | null) ?? undefined,
        businessName: (billingAccount.business_name as string | null) ?? undefined,
      };
    }
  }

  if (!row.person_id) {
    throw new InvoicingProviderError("Payment missing person_id for document payer", {
      retryable: false,
    });
  }

  const { data: person, error: personError } = await service
    .from("people")
    .select("name, email")
    .eq("id", row.person_id)
    .single();

  if (personError || !person?.name) {
    throw new InvoicingProviderError("Payer person not found", { retryable: false });
  }

  const { data: tenant, error: tenantError } = await service
    .from("tenants")
    .select("language_default, skin, labels, payment_flow, client_booking, teaches_classes")
    .eq("id", row.tenant_id)
    .single();

  if (tenantError || !tenant) {
    throw new InvoicingProviderError("Tenant not found", { retryable: false });
  }

  let originalExternalDocumentId: string | undefined;
  if (params.documentKind === "refund" && row.refunds_payment_id) {
    const { data: original } = await service
      .from("payments")
      .select("external_document_id")
      .eq("id", row.refunds_payment_id)
      .maybeSingle();
    originalExternalDocumentId =
      (original?.external_document_id as string | null) ?? undefined;
  }

  const language = languageOf(tenant.language_default, "he");
  return {
    tenantId: row.tenant_id,
    paymentId: row.id,
    documentKind: params.documentKind,
    language,
    currency: row.currency,
    pretaxAmountMinor: row.pretax_amount_minor,
    vatAmountMinor: row.vat_amount_minor,
    totalAmountMinor: row.total_amount_minor,
    vatRate: Number(row.vat_rate),
    payer: {
      name: row.document_name?.trim() || (person.name as string),
      email: (person.email as string | null) ?? undefined,
      noReceipts: row.document_send_after_issue === false || await getsNoReceipts(service, row.person_id),
    },
    buyer,
    originalExternalDocumentId,
    paymentMethod: parsePaymentMethod(row.payment_method),
    payerReference: row.payer_reference,
    paymentMethodName: row.payment_method_name,
    paidAt: row.paid_at,
    description: params.documentKind === "refund" ? typedWhatFor(row.description) : await saleComment(service, row, tenant as Record<string, unknown>, language),
  };
}
