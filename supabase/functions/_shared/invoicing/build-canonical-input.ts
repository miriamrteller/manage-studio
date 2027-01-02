import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import type { CanonicalDocumentInput, DocumentKind, SaleDocumentKind } from "./types.ts";
import { InvoicingProviderError } from "./types.ts";
import type { Language } from "../email-dist/i18n/languages.js";
import { RECEIPT_LANGUAGE_COLUMNS, receiptLanguage } from "../email-dist/receiptLanguage.js";
import { getsNoReceipts, receiptLanguageChoiceOf } from "../no-receipts.ts";
import { receiptDetailsOf } from "../receipt-details.ts";
import { paymentCommentFacts, type QuoteForComment, receiptComment, typedWhatFor } from "../email-dist/receiptComment.js";
import { isImportedPayment } from "../email-dist/importedReceipts.js";
import { isPaymentMethod } from "../email-dist/paymentMethods.js";

interface BuildParams {
  paymentId: string;
  documentKind: DocumentKind;
  /** document_queue.sale_document_kind: fixed when queued. */
  saleDocumentKind?: SaleDocumentKind | null;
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
  return isPaymentMethod(value) ? value : null;
}

/**
 * What the receipt says it is for (owner, 29 Dec 2026): the details the studio chose in Finance ›
 * Receipt settings (the shoot's title and date to start), from what is known about the payment.
 * Never a guess, a code, the words OpalSwift writes on a payment for itself, or the studio's own
 * notes on a project. One rule for every invoicing service and the Make receipt panel
 * (receiptComment). What the studio wrote in the comment box wins; blank when nothing is known.
 */
async function saleComment(
  service: SupabaseClient,
  row: PaymentRow,
  tenant: Record<string, unknown>,
  language: Language,
): Promise<string> {
  const own = row.document_comment?.trim();
  if (own) return own;
  // A receipt is final: with a detail that couldn't be read, it is tried again rather than made without it.
  const notRead = (table: string) => new InvoicingProviderError(`Receipt comment: ${table} could not be read`, { retryable: true });
  const one = async (table: string, columns: string, column: string, value: string | null | undefined) => {
    if (!value) return null;
    const { data, error } = await service.from(table).select(columns).eq("tenant_id", row.tenant_id).eq(column, value).limit(1).maybeSingle();
    if (error) throw notRead(table);
    return data as Record<string, unknown> | null;
  };
  const imported = isImportedPayment(row);
  const [request, sheetRow] = await Promise.all([
    row.job_payment_request_id
      ? one("job_payment_requests", "label, engagement_id", "id", row.job_payment_request_id)
      : one("job_payment_requests", "label, engagement_id", "payment_id", row.id),
    imported ? one("imported_income", "extra", "payment_id", row.id) : null,
  ]);
  const engagementId = row.engagement_id ?? (request?.engagement_id as string | null | undefined) ?? null;
  const [engagement, quotes, job] = await Promise.all([
    one("engagements", "offering_id, booked_starts_at", "id", engagementId),
    engagementId
      ? service.from("quotes").select("title, shoot_date, notes, status, created_at").eq("tenant_id", row.tenant_id).eq("engagement_id", engagementId)
        .then(({ data, error }) => {
          if (error) throw notRead("quotes");
          return (data ?? []) as QuoteForComment[];
        })
      : [],
    one("job_details", "location", "engagement_id", engagementId),
  ]);
  const offering = await one("offerings", "name", "id", row.offering_id ?? (engagement?.offering_id as string | null | undefined));
  return receiptComment(
    paymentCommentFacts({
      ...row,
      imported,
      offeringName: offering?.name as string | null | undefined,
      requestLabel: request?.label as string | null | undefined,
      extra: sheetRow?.extra,
      quotes,
      shootStartsAt: engagement?.booked_starts_at as string | null | undefined,
      location: job?.location as string | null | undefined,
    }, language),
    tenant.receipt_comment_parts as string[] | null | undefined,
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
    const { data: engagement, error: engagementError } = await service
      .from("engagements")
      .select("billing_account_id")
      .eq("id", row.engagement_id)
      .eq("tenant_id", row.tenant_id)
      .maybeSingle();
    if (engagementError) throw couldNotRead("enrolment", engagementError);
    billingAccountId = (engagement?.billing_account_id as string | null) ?? null;
  }

  let buyer: CanonicalDocumentInput["buyer"];
  if (billingAccountId) {
    const { data: billingAccount, error: billingError } = await service
      .from("billing_accounts")
      .select("business_tax_id, business_name")
      .eq("id", billingAccountId)
      .eq("tenant_id", row.tenant_id)
      .maybeSingle();
    if (billingError) throw couldNotRead("billing account", billingError);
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

  const details = await receiptDetailsOf(service, { tenantId: row.tenant_id, personId: row.person_id }).catch(() => {
    throw new InvoicingProviderError("The client's details for the receipt could not be read", { retryable: true });
  });
  // What the studio filled in for the client, else the number on the account that paid.
  if (details?.taxNumber) buyer = { ...buyer, businessTaxId: details.taxNumber };

  // A child's receipt with the parent's number has the parent's name: a name and a number of two
  // different people make a wrong receipt. Without a number, or with a name of its own, as before.
  const ownName = person.name as string;
  const printedName = row.document_name?.trim() || ownName;
  const numberIsAnothers = !!details?.taxNumber && !!details.name && details.personId !== row.person_id;
  const payerName = numberIsAnothers && printedName === ownName ? details.name as string : printedName;

  const { data: tenant, error: tenantError } = await service
    .from("tenants")
    .select(`${RECEIPT_LANGUAGE_COLUMNS}, receipt_comment_parts`)
    .eq("id", row.tenant_id)
    .single();

  if (tenantError || !tenant) {
    throw new InvoicingProviderError("Tenant not found", { retryable: false });
  }

  let originalExternalDocumentId: string | undefined;
  if (params.documentKind === "refund" && row.refunds_payment_id) {
    const { data: original, error: originalError } = await service
      .from("payments")
      .select("external_document_id")
      .eq("id", row.refunds_payment_id)
      .eq("tenant_id", row.tenant_id)
      .maybeSingle();
    if (originalError) throw couldNotRead("refunded payment", originalError);
    originalExternalDocumentId =
      (original?.external_document_id as string | null) ?? undefined;
  }

  const language = receiptLanguage(tenant as Record<string, unknown>, { receipt_language: await receiptLanguageChoiceOf(service, row.person_id) });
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
      name: payerName,
      email: (person.email as string | null) ?? undefined,
      noReceipts: row.document_send_after_issue === false || await getsNoReceipts(service, row.person_id),
      address: details?.address ?? null,
      phone: details?.phone ?? null,
    },
    buyer,
    originalExternalDocumentId,
    saleDocumentKind: params.saleDocumentKind ?? null,
    paymentMethod: parsePaymentMethod(row.payment_method),
    payerReference: row.payer_reference,
    paymentMethodName: row.payment_method_name,
    paidAt: row.paid_at,
    description: params.documentKind === "refund" ? typedWhatFor(row.description) : await saleComment(service, row, tenant as Record<string, unknown>, language),
  };
}

/**
 * A read that failed is not an empty one: a document made without it could miss the buyer's number
 * or the original's reference. Nothing was asked of the invoicing service yet, so it is tried again.
 */
function couldNotRead(what: string, error: { message: string }): InvoicingProviderError {
  return new InvoicingProviderError(`The ${what} for the document could not be read: ${error.message}`, { retryable: true });
}
