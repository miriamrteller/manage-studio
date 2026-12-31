import { AlreadyChargedError } from "../already-charged.ts";
import { DatabaseFailedError, mustRead } from "../../edge-runtime/must-read.ts";
import { reportEdgeError } from "../../monitoring.ts";
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import { auditPaymentPendingCreated } from "../payment-audit.ts";
import type { ChargeMetadata } from "../types.ts";

/**
 * The payment row exists before the client opens Takbull's page, so the notice settles a row
 * we already know (and its amount is ours, not the notice's). Its provider_payment_ref moves:
 *   1. `takbull_new_<uuid>` while the order is being created;
 *   2. Takbull's order `uniqId` once GetTakbullPaymentPageRedirectUrl answers (callers that tag
 *      the row afterwards, e.g. project payment requests, find it by this);
 *   3. Takbull's `transactionInternalNumber` once the payment settles (refunds need it).
 * Our payment id is sent as `order_reference`, so a notice can always be matched to this row.
 */
export interface TakbullPaymentRow {
  id: string;
  tenant_id: string;
  engagement_id: string | null;
  billing_account_id: string | null;
  charge_type: string;
  status: string;
  provider_payment_ref: string;
  total_amount_minor: number;
  pretax_amount_minor: number;
  vat_amount_minor: number;
  vat_rate: number;
  currency: string;
  person_id: string | null;
  offering_id: string | null;
  job_payment_request_id: string | null;
  /** The document asked for with this charge, fixed when it was made (payments.sale_document_kind). */
  sale_document_kind?: string | null;
}

const ROW_COLUMNS =
  "id, tenant_id, engagement_id, billing_account_id, charge_type, status, provider_payment_ref, total_amount_minor, pretax_amount_minor, vat_amount_minor, vat_rate, currency, person_id, offering_id, job_payment_request_id, sale_document_kind";

export async function insertPendingTakbullPayment(
  service: SupabaseClient,
  params: {
    amountMinor: number;
    currency: string;
    metadata: ChargeMetadata;
    saveCard: boolean;
    /** Bit (PaymentMethodType 21) instead of the card page. */
    payWith?: "bit";
    /** The card page shown inside our checkout (see findReusableTakbullOrder). */
    embedded?: boolean;
    /** One charge attempt (unique): a renewal month + attempt, or a card link + month. */
    chargeKey?: string | null;
    /** The month (YYYY-MM) a renewal or card-link payment pays. */
    paidForPeriod?: string | null;
    /** The document Takbull is asked to issue with this charge. */
    saleDocumentKind?: "receipt" | "tax_invoice_receipt" | null;
  },
): Promise<{ paymentId: string; ref: string }> {
  const { metadata, amountMinor, currency } = params;

  // Nothing has been sent to Takbull yet: a failure here is ours, never a declined card.
  const engagement = mustRead(
    await service.from("engagements").select("id, person_id, offering_id").eq("id", metadata.engagement_id).single(),
    "the enrolment",
  );
  if (!engagement) {
    throw new Error(`Engagement not found for pending Takbull payment: ${metadata.engagement_id}`);
  }
  const { data: person } = await service
    .from("people")
    .select("account_id")
    .eq("id", engagement.person_id)
    .single();

  const ref = `takbull_new_${crypto.randomUUID()}`;
  const { data: inserted, error: insertError } = await service
    .from("payments")
    .insert({
      tenant_id: metadata.tenant_id,
      account_id: person?.account_id ?? null,
      person_id: metadata.person_id ?? engagement.person_id,
      offering_id: metadata.offering_id ?? engagement.offering_id,
      engagement_id: metadata.engagement_id,
      billing_account_id: metadata.billing_account_id,
      charge_type: metadata.charge_type,
      provider: "takbull",
      provider_payment_ref: ref,
      payment_method: params.payWith === "bit" ? "bit" : "card",
      pretax_amount_minor: Number(metadata.pretax_amount_minor ?? 0),
      vat_rate: Number(metadata.vat_rate ?? 0),
      vat_amount_minor: Number(metadata.vat_amount_minor ?? 0),
      total_amount_minor: amountMinor,
      currency: currency.toUpperCase(),
      status: "pending",
      description: `${metadata.charge_type} payment ${metadata.engagement_id} (pending Takbull)`,
      sale_document_kind: params.saleDocumentKind ?? null,
    })
    .select("id")
    .single();
  if (insertError || !inserted) throw new DatabaseFailedError("the new payment", insertError?.message ?? "no row", "save");

  const paymentId = inserted.id as string;
  const { error: orderError } = await service.from("takbull_orders").insert({
    payment_id: paymentId,
    tenant_id: metadata.tenant_id,
    metadata: params.embedded ? { ...metadata, [EMBEDDED_PAGE_KEY]: "1" } : metadata,
    save_card: params.saveCard,
    charge_key: params.chargeKey ?? null,
    paid_for_period: params.paidForPeriod ?? null,
  });
  if (orderError) {
    // Lost a race for the same charge attempt: drop our row, the other one stands.
    await service.from("payments").delete().eq("id", paymentId).eq("status", "pending");
    if ((orderError as { code?: string }).code === "23505") throw new TakbullDuplicateChargeError();
    throw new DatabaseFailedError("the new Takbull order", orderError.message, "save");
  }
  await auditPaymentPendingCreated(service, {
    tenantId: metadata.tenant_id,
    paymentId,
    providerPaymentRef: ref,
    engagementId: metadata.engagement_id,
    chargeType: metadata.charge_type,
    provider: "takbull",
    amountMinor,
    currency: currency.toUpperCase(),
  });
  return { paymentId, ref };
}

/** Marks a Takbull order whose card page was made for our in-checkout window. */
const EMBEDDED_PAGE_KEY = "takbull_embedded_page";

/** How long an unpaid in-checkout card page is offered again instead of making a new order. */
export const REUSE_PENDING_ORDER_MS = 15 * 60 * 1000;

/**
 * An unpaid Takbull card page, made in the last 15 minutes for the same enrolment, charge and
 * amount, to show again. Pressing Pay twice, going back or reloading then never makes a second
 * payable order for one charge. Bit orders, project payment requests and pay links never match.
 */
export async function findReusableTakbullOrder(
  service: SupabaseClient,
  params: { tenantId: string; engagementId: string; chargeType: string; amountMinor: number; currency: string; now?: Date },
): Promise<{ paymentId: string; uniqId: string } | null> {
  const since = new Date((params.now ?? new Date()).getTime() - REUSE_PENDING_ORDER_MS).toISOString();
  const { data: rows, error } = await service
    .from("payments")
    .select("id, provider_payment_ref, created_at")
    .eq("tenant_id", params.tenantId)
    .eq("engagement_id", params.engagementId)
    .eq("charge_type", params.chargeType)
    .eq("provider", "takbull")
    .eq("status", "pending")
    .eq("payment_method", "card")
    .eq("total_amount_minor", params.amountMinor)
    .eq("currency", params.currency.toUpperCase())
    .is("job_payment_request_id", null)
    .gte("created_at", since)
    .order("created_at", { ascending: false })
    .limit(5);
  if (error) throw error;
  for (const row of rows ?? []) {
    const ref = row.provider_payment_ref as string;
    if (!ref || ref.startsWith("takbull_new_")) continue;
    const order = await loadTakbullOrder(service, row.id as string);
    const meta = order?.metadata as Record<string, unknown> | undefined;
    if (order?.uniq_id && order.uniq_id === ref && meta?.[EMBEDDED_PAGE_KEY] === "1") {
      return { paymentId: row.id as string, uniqId: order.uniq_id };
    }
  }
  return null;
}

/** The same charge attempt was already sent to Takbull: nothing is charged again. */
export class TakbullDuplicateChargeError extends AlreadyChargedError {
  constructor() {
    super("This Takbull charge attempt was already sent");
    this.name = "TakbullDuplicateChargeError";
  }
}

export interface TakbullOrderRow {
  payment_id: string;
  tenant_id: string;
  uniq_id: string | null;
  metadata: ChargeMetadata;
  save_card: boolean;
  charge_key?: string | null;
  paid_for_period?: string | null;
}

const ORDER_COLUMNS = "payment_id, tenant_id, uniq_id, metadata, save_card, charge_key, paid_for_period";

/**
 * The order already made for a charge attempt, with its payment's status, or null. A pending
 * or paid attempt is never sent to Takbull again; a failed one frees its key.
 */
export async function findTakbullChargeAttempt(
  service: SupabaseClient,
  chargeKey: string,
): Promise<(TakbullOrderRow & { status: string | null }) | null> {
  const { data, error } = await service
    .from("takbull_orders")
    .select(ORDER_COLUMNS)
    .eq("charge_key", chargeKey)
    .maybeSingle();
  if (error) throw new DatabaseFailedError("earlier tries of this charge", error.message);
  if (!data) return null;
  // An attempt whose state we can't read may be paid: never treat it as free to charge again.
  const payment = mustRead(
    await service.from("payments").select("status").eq("id", (data as TakbullOrderRow).payment_id).maybeSingle(),
    "the earlier payment",
  );
  return { ...(data as TakbullOrderRow), status: (payment?.status as string | null) ?? null };
}

/** A failed attempt frees its key, so the same month can be tried again. */
export async function releaseTakbullChargeKey(service: SupabaseClient, paymentId: string): Promise<void> {
  await service.from("takbull_orders").update({ charge_key: null }).eq("payment_id", paymentId);
}

export async function loadTakbullOrder(service: SupabaseClient, paymentId: string): Promise<TakbullOrderRow | null> {
  const { data, error } = await service
    .from("takbull_orders")
    .select(ORDER_COLUMNS)
    .eq("payment_id", paymentId)
    .maybeSingle();
  if (error) throw error;
  return (data ?? null) as TakbullOrderRow | null;
}

/** Takbull answered with its order id: the payment and the order both carry it from now on. */
export async function setTakbullOrderRef(service: SupabaseClient, paymentId: string, uniqId: string): Promise<void> {
  const { error } = await service
    .from("payments")
    .update({ provider_payment_ref: uniqId })
    .eq("id", paymentId)
    .eq("status", "pending");
  if (error) throw error;
  const { error: orderError } = await service.from("takbull_orders").update({ uniq_id: uniqId }).eq("payment_id", paymentId);
  if (orderError) throw orderError;
}

export async function markTakbullOrderFailed(service: SupabaseClient, paymentId: string): Promise<void> {
  const save = () => service.from("payments").update({ status: "failed" }).eq("id", paymentId).eq("status", "pending");
  let { error } = await save();
  if (error) ({ error } = await save());
  if (error) {
    // It keeps its key, so this month is never charged again until someone looks: say so.
    console.error("[takbull] declined, but not marked failed:", paymentId, error.message);
    await reportEdgeError(new DatabaseFailedError("a declined charge", error.message, "save"), "takbull-charge", {
      payment_id: paymentId,
      step: "after_declined",
    });
    return;
  }
  await releaseTakbullChargeKey(service, paymentId);
}

/** The Takbull payment for a notice: by our id (order_reference), checked against Takbull's ids. */
export async function loadTakbullPayment(
  service: SupabaseClient,
  params: { orderReference?: string | null; uniqId?: string | null; transactionInternalNumber?: string | null },
): Promise<TakbullPaymentRow | null> {
  if (params.orderReference && /^[0-9a-f-]{36}$/i.test(params.orderReference)) {
    const { data, error } = await service
      .from("payments")
      .select(ROW_COLUMNS)
      .eq("id", params.orderReference)
      .eq("provider", "takbull")
      .maybeSingle();
    if (error) throw error;
    if (data) return data as TakbullPaymentRow;
  }
  for (const ref of [params.uniqId, params.transactionInternalNumber]) {
    if (!ref) continue;
    const { data, error } = await service
      .from("payments")
      .select(ROW_COLUMNS)
      .eq("provider_payment_ref", ref)
      .eq("provider", "takbull")
      .maybeSingle();
    if (error) throw error;
    if (data) return data as TakbullPaymentRow;
  }
  return null;
}
