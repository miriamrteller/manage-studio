import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import type {
  TakbullApi,
  TakbullChargeTokenRequest,
  TakbullChargeTokenResult,
  TakbullOrderRequest,
  TakbullRefundRequest,
} from "../takbull/client.ts";
import { ManualRefundRequiredError, RefundNotMadeError } from "../refund-errors.ts";
import { TakbullApiError, takbullPaymentPageUrl, takbullTokenOutcome } from "../takbull/client.ts";

// One rule for what a saved-card charge answer means, shared by every caller.
export { TAKBULL_TOKEN_PAID_STATUS, takbullTokenOutcome } from "../takbull/client.ts";
import { takbullApiForTenant } from "../takbull/index.ts";
import {
  findReusableTakbullOrder,
  findTakbullChargeAttempt,
  insertPendingTakbullPayment,
  markTakbullOrderFailed,
  releaseTakbullChargeKey,
  setTakbullOrderRef,
  TakbullDuplicateChargeError,
} from "../takbull/pending-charge.ts";
import { finalisePayment } from "../finalise-payment.ts";
import { chargeKeyPeriod } from "../billing-time.ts";
import type { ChargeMetadata, ChargeParams, ChargeResult, PaymentEvent, PaymentProvider } from "../types.ts";
import { loadPayer, type TakbullPayer } from "../takbull/payer.ts";
import { DatabaseFailedError, mustRead } from "../../edge-runtime/must-read.ts";
import { reportEdgeError } from "../../monitoring.ts";
import { minorToMajor } from "../../email-dist/money.js";
import type { Language } from "../../email-dist/i18n/languages.js";
import { RECEIPT_LANGUAGE_COLUMNS, receiptLanguage } from "../../email-dist/receiptLanguage.js";

type Env = { get(k: string): string | undefined };
const env = (): Env | undefined => (globalThis as { Deno?: { env: Env } }).Deno?.env;

/** Where Takbull sends the payment notice (the takbull-ipn function). */
export function takbullIpnUrl(): string {
  const supabaseUrl = env()?.get("SUPABASE_URL")?.trim();
  if (!supabaseUrl) throw new Error("SUPABASE_URL is not set: required for the Takbull notice URL");
  return `${supabaseUrl.replace(/\/+$/, "")}/functions/v1/takbull-ipn`;
}

function appUrl(path: string): string {
  const base = env()?.get("APP_URL")?.trim();
  if (!base) throw new Error("APP_URL is not set: required for the Takbull return URLs");
  return `${base.replace(/\/+$/, "")}${path}`;
}

/**
 * Pure: the Refund request (docs: RefundType 2 "Cancel with document", 4 "Partial refund with
 * document"; RefundAmount "Required for partial refund"). The whole payment, with nothing
 * refunded before, cancels the deal with its document; anything else is a partial refund with
 * its document, for the amount asked.
 */
export function buildTakbullRefund(input: {
  transactionInternalNumber: string;
  amountMinor: number;
  totalMinor: number;
  alreadyRefundedMinor: number;
  comments?: string;
}): TakbullRefundRequest {
  const whole = input.alreadyRefundedMinor <= 0 && input.amountMinor === input.totalMinor;
  return {
    RefundType: whole ? 2 : 4,
    RefundAmount: whole ? null : minorToMajor(input.amountMinor),
    TransactionInternalNumber: input.transactionInternalNumber,
    ...(input.comments ? { Comments: input.comments.slice(0, 200) } : {}),
  };
}

/** Takbull's transaction number (digits), stored as provider_payment_ref when a payment settles. */
function isTakbullTransactionNumber(ref: string): boolean {
  return /^\d+$/.test(ref);
}

/**
 * Pure: the month a charge pays, from its key. Renewals: `renewal-<enrolment>-<YYYY-MM>` (with
 * `-a<attempt>` for Takbull); card links: `cardlink_<plan>_<YYYY-MM>`. Null for anything else.
 */
export function takbullChargePeriod(key: string | null | undefined): string | null {
  return chargeKeyPeriod(key);
}

/**
 * Pure: one key per renewal attempt. A first try and each retry after a decline are separate
 * charges; the same attempt is never sent twice, even while its result is still unclear.
 */
export function takbullRenewalKey(renewalKey: string, attemptCount: number): string {
  return `${renewalKey}-a${Math.max(0, Math.trunc(attemptCount))}`;
}

/** Pure: this attempt's key and those of every earlier attempt for the same month, newest first. */
export function takbullAttemptKeys(key: string): string[] {
  const match = /^(.+)-a(\d+)$/.exec(key);
  if (!match) return [key];
  return Array.from({ length: Number(match[2]) + 1 }, (_, i) => takbullRenewalKey(match[1], Number(match[2]) - i));
}

/** The reference a saved-card payment keeps: Takbull's order number (not a transaction number). */
export function takbullTokenOrderRef(orderId: number | string | null | undefined, fallback: string): string {
  return orderId != null && String(orderId) !== "" && String(orderId) !== "0" ? `takbull_order_${orderId}` : fallback;
}

/**
 * Pure: the order Takbull's payment page is created from.
 *  - order_reference is our payment id, so every notice maps to one row we already hold.
 *  - Instalments ask for DealType 2 with the most payments allowed; otherwise a regular deal.
 *    The card token comes back on every approved card transaction (no flag needed).
 *  - The document is issued with the charge (CreateDocument), as the studio's chosen type.
 */
export function buildTakbullOrder(input: {
  paymentId: string;
  amountMinor: number;
  currency: string;
  language: Language;
  documentType: number;
  payer: TakbullPayer;
  lineName: string;
  lineDescription?: string;
  installments?: number;
  /** Bit (PaymentMethodType 21); on a phone, IsMobile asks for the link that opens the Bit app. */
  payWith?: "bit";
  isMobile?: boolean;
  /** Shown inside our checkout: Takbull posts the result to the page (no redirect). */
  embed?: boolean;
  ipnUrl: string;
  successUrl: string;
  cancelUrl: string;
}): TakbullOrderRequest {
  const total = minorToMajor(input.amountMinor);
  const bit = input.payWith === "bit";
  // Bit is one payment: the docs give instalments (DealType 2) for the card page only.
  const instalments = !bit && input.installments && input.installments > 1 ? Math.min(input.installments, 36) : 1;
  const currency = input.currency.toUpperCase();
  return {
    order_reference: input.paymentId,
    OrderTotalSum: total,
    RedirectAddress: input.successUrl,
    CancelReturnAddress: input.cancelUrl,
    IPNAddress: input.ipnUrl,
    // Inside our checkout, Takbull posts the result to the page (PostProcessMethod 1); a page
    // opened on its own redirects back (0). Neither one settles anything: only takbull-ipn does.
    ...(input.embed && !bit
      ? { DisplayType: "iframe" as const, PostProcessMethod: "1" as const }
      : { DisplayType: "redirect" as const, PostProcessMethod: "0" as const }),
    ...(bit ? { PaymentMethodType: 21 as const, ...(input.isMobile ? { IsMobile: true } : {}) } : {}),
    Language: input.language,
    ...(currency === "ILS" || currency === "USD" || currency === "EUR" ? { Currency: currency } : {}),
    CustomerFullName: input.payer.name,
    ...(input.payer.phone ? { CustomerPhoneNumber: input.payer.phone } : {}),
    Customer: {
      CustomerFullName: input.payer.name,
      ...(input.payer.email ? { Email: input.payer.email } : {}),
      ...(input.payer.phone ? { PhoneNumber: input.payer.phone } : {}),
      ...(input.payer.identityNumber ? { IdentityNumber: input.payer.identityNumber } : {}),
      ...(input.payer.address ? { Address: { Address1: input.payer.address } } : {}),
    },
    DealType: instalments > 1 ? 2 : 1,
    ...(instalments > 1 ? { MaxNumberOfPayments: instalments, NumberOfPayments: 1 } : {}),
    CreateDocument: true,
    DocumentType: input.documentType,
    Products: [
      {
        ProductName: input.lineName,
        Description: input.lineDescription ?? input.lineName,
        Price: total,
        Quantity: 1,
      },
    ],
  };
}

/**
 * Pure: the saved-card charge (ChargeToken). The same order as the page, without page-only
 * settings, plus the card. One regular payment.
 */
export function buildTakbullTokenCharge(
  input: Omit<Parameters<typeof buildTakbullOrder>[0], "installments" | "payWith" | "isMobile"> & { cardToken: string },
): TakbullChargeTokenRequest {
  const {
    DisplayType: _display,
    PostProcessMethod: _post,
    IsMobile: _mobile,
    PaymentMethodType: _method,
    MaxNumberOfPayments: _max,
    NumberOfPayments: _n,
    ...order
  } = buildTakbullOrder({ ...input, installments: 1 });
  return { ...order, DealType: 1, CreditCard: { CardExternalToken: input.cardToken } };
}

/**
 * Takbull card payments (docs/plans/TAKBULL-INTEGRATION.md). A hosted Takbull page per payment
 * (PR 2), whose result arrives only through the takbull-ipn function, which re-checks it with
 * Takbull before anything settles. Monthly fees are charged to the saved card (PR 3,
 * chargeWithToken), decided by ChargeToken's own answer. Refunds go through Refund (PR 4).
 */
export class TakbullPaymentProvider implements PaymentProvider {
  readonly slug = "takbull";

  constructor(
    private readonly service: SupabaseClient,
    private readonly apiFor: (tenantId: string) => Promise<TakbullApi> = (tenantId) =>
      takbullApiForTenant(service, tenantId),
    private readonly finalise: typeof finalisePayment = finalisePayment,
  ) {}

  async createCharge(params: ChargeParams): Promise<ChargeResult> {
    if (params.savedToken) return await this.chargeWithToken(params);
    const { metadata } = params;
    // First: no keys means "not configured" (checkout then falls back to pay at the studio).
    const api = await this.apiFor(metadata.tenant_id);

    // A card link pays one month: sending it again reuses the page still waiting to be paid,
    // so a parent can never pay the same month twice from two links.
    const period = params.idempotencyKey?.startsWith("cardlink_") ? takbullChargePeriod(params.idempotencyKey) : null;
    const chargeKey = period ? params.idempotencyKey : null;
    if (chargeKey) {
      const existing = await findTakbullChargeAttempt(this.service, chargeKey);
      if (existing?.status === "pending" && existing.uniq_id) {
        return { providerPaymentRef: existing.uniq_id, pageUrl: takbullPaymentPageUrl(existing.uniq_id), pendingWebhook: true };
      }
      if (existing?.status === "succeeded") throw new TakbullDuplicateChargeError();
      if (existing) await releaseTakbullChargeKey(this.service, existing.payment_id);
    }

    // The same charge asked for again (Pay pressed twice, back, reload): show the same unpaid
    // page rather than make a second order the client could also pay.
    const embedded = params.embed === true && params.payWith !== "bit";
    if (embedded && metadata.engagement_id) {
      const reusable = await findReusableTakbullOrder(this.service, {
        tenantId: metadata.tenant_id,
        engagementId: metadata.engagement_id,
        chargeType: metadata.charge_type,
        amountMinor: params.amountMinor,
        currency: params.currency,
      });
      if (reusable) {
        return { providerPaymentRef: reusable.uniqId, pageUrl: takbullPaymentPageUrl(reusable.uniqId), pendingWebhook: true };
      }
    }

    const { data: tenant } = await this.service
      .from("tenants")
      .select(`${RECEIPT_LANGUAGE_COLUMNS}, takbull_document_type`)
      .eq("id", metadata.tenant_id)
      .single();
    const payer = await loadPayer(this.service, metadata.billing_account_id);
    const saveCard = metadata.charge_type === "initial" || params.saveCard === true || metadata.save_card === "1";
    const { paymentId } = await insertPendingTakbullPayment(this.service, {
      // The document asked for now: a status change before Takbull's notice never relabels it.
      saleDocumentKind: Number(tenant?.takbull_document_type) === 400 ? "receipt" : "tax_invoice_receipt",
      amountMinor: params.amountMinor,
      currency: params.currency,
      metadata,
      saveCard,
      payWith: params.payWith,
      embedded,
      chargeKey,
      paidForPeriod: period,
    });

    const order = buildTakbullOrder({
      paymentId,
      amountMinor: params.amountMinor,
      currency: params.currency,
      // Takbull has one language for its payment page and the receipt it makes.
      language: receiptLanguage(tenant as Record<string, unknown> | null, { receipt_language: payer.receiptLanguage }),
      documentType: Number(tenant?.takbull_document_type) === 400 ? 400 : 320,
      payer,
      lineName: params.lineItem.name,
      lineDescription: params.lineItem.description,
      installments: params.installments,
      payWith: params.payWith,
      isMobile: params.isMobile,
      embed: embedded,
      ipnUrl: takbullIpnUrl(),
      successUrl: params.returnUrls?.success ?? appUrl("/enrol/complete"),
      cancelUrl: params.returnUrls?.failure ?? appUrl("/enrol/failed"),
    });

    let uniqId: string;
    let bitAppUrl: string | undefined;
    try {
      ({ uniqId, url: bitAppUrl } = await api.getPaymentPageRedirectUrl(order));
    } catch (err) {
      await markTakbullOrderFailed(this.service, paymentId);
      throw err;
    }
    await setTakbullOrderRef(this.service, paymentId, uniqId);

    // Bit on a phone: Takbull's link opens the Bit app; otherwise its payment page.
    const pageUrl = params.payWith === "bit" && params.isMobile && bitAppUrl ? bitAppUrl : takbullPaymentPageUrl(uniqId);
    return { providerPaymentRef: uniqId, pageUrl, pendingWebhook: true };
  }

  /**
   * A month charged to the saved card (ChargeToken), with no client present. ChargeToken's own
   * answer decides (see takbullTokenOutcome):
   *  - paid: the payment settles here and the plan moves past that month;
   *  - declined (or Takbull refused the request): the payment fails and this throws, so the
   *    monthly run counts a failed attempt and tries again later;
   *  - no answer, or a status that is not final: the payment stays pending, nothing throws,
   *    and this attempt is never sent again (it may have gone through). If Takbull later sends
   *    a notice for it, takbull-ipn checks it with Takbull and settles it.
   * The same attempt (idempotencyKey) is never sent twice.
   */
  async chargeWithToken(params: ChargeParams): Promise<ChargeResult> {
    const { metadata } = params;
    if (!params.savedToken) throw new Error("Takbull: no saved card to charge");
    const api = await this.apiFor(metadata.tenant_id);

    // A declined attempt gives its key back, so any attempt for this month that still has one is
    // paid or waiting for an answer: the card is never charged for the month again.
    for (const key of takbullAttemptKeys(params.idempotencyKey)) {
      const existing = await findTakbullChargeAttempt(this.service, key);
      if (!existing) continue;
      if (existing.status === "failed") {
        await releaseTakbullChargeKey(this.service, existing.payment_id);
        continue;
      }
      // Paid, but the plan didn't move on (see settlePaidCharge): put that right now.
      if (existing.status === "succeeded" && metadata.charge_type === "renewal") {
        await this.finalisePaidCharge(existing.payment_id, metadata, takbullChargePeriod(key));
      }
      throw new TakbullDuplicateChargeError();
    }

    const tenant = mustRead(
      await this.service
        .from("tenants")
        .select(`${RECEIPT_LANGUAGE_COLUMNS}, takbull_document_type`)
        .eq("id", metadata.tenant_id)
        .single(),
      "the studio's receipt settings",
    );
    const payer = await loadPayer(this.service, metadata.billing_account_id);
    const period = takbullChargePeriod(params.idempotencyKey);
    const { paymentId, ref } = await insertPendingTakbullPayment(this.service, {
      // The document asked for now: a status change before Takbull's notice never relabels it.
      saleDocumentKind: Number(tenant?.takbull_document_type) === 400 ? "receipt" : "tax_invoice_receipt",
      amountMinor: params.amountMinor,
      currency: params.currency,
      metadata,
      saveCard: false,
      chargeKey: params.idempotencyKey,
      paidForPeriod: period,
    });
    const language = receiptLanguage(tenant as Record<string, unknown> | null, { receipt_language: payer.receiptLanguage });

    const request = buildTakbullTokenCharge({
      paymentId,
      amountMinor: params.amountMinor,
      currency: params.currency,
      language,
      documentType: Number(tenant?.takbull_document_type) === 400 ? 400 : 320,
      payer,
      lineName: params.lineItem.name,
      lineDescription: params.lineItem.description,
      ipnUrl: takbullIpnUrl(),
      successUrl: params.returnUrls?.success ?? appUrl("/enrol/complete"),
      cancelUrl: params.returnUrls?.failure ?? appUrl("/enrol/failed"),
      cardToken: params.savedToken,
    });

    let answer: TakbullChargeTokenResult;
    try {
      answer = await api.chargeToken(request);
    } catch (err) {
      const details = err instanceof TakbullApiError ? err.details : null;
      const refused = details?.code != null ||
        (details?.httpStatus != null && details.httpStatus < 500 && details.httpStatus !== 429);
      if (refused) {
        // Takbull answered: nothing was charged.
        await markTakbullOrderFailed(this.service, paymentId);
        throw err;
      }
      // No answer (network, timeout, server error): it may have gone through. Keep it pending.
      await this.auditUnclear(metadata.tenant_id, paymentId, err instanceof Error ? err.message : "no answer");
      return { providerPaymentRef: ref, pendingWebhook: true };
    }

    const outcome = takbullTokenOutcome(answer);
    if (outcome === "declined") {
      await markTakbullOrderFailed(this.service, paymentId);
      throw new Error(answer.internalDescription || "Takbull: the card charge did not go through");
    }
    const orderRef = takbullTokenOrderRef(answer.orderId, ref);
    if (outcome === "unclear") {
      await this.service.from("payments").update({ provider_payment_ref: orderRef }).eq("id", paymentId).eq("status", "pending");
      await this.auditUnclear(metadata.tenant_id, paymentId, `order status ${answer.orderStatus ?? "missing"}`);
      return { providerPaymentRef: orderRef, pendingWebhook: true };
    }

    await this.settlePaidCharge(paymentId, orderRef, metadata, period);
    return { providerPaymentRef: orderRef };
  }

  /**
   * The card was charged. From here nothing may look like a declined card: that would tell the
   * family it failed and charge them again. A failure is reported and written down, and the next
   * run finds this attempt by its key and finishes it instead of charging.
   */
  private async settlePaidCharge(paymentId: string, orderRef: string, metadata: ChargeMetadata, period: string | null): Promise<void> {
    try {
      const save = () =>
        this.service
          .from("payments")
          .update({ provider_payment_ref: orderRef, status: "succeeded", paid_at: new Date().toISOString(), payment_method: "card" })
          .eq("id", paymentId)
          .eq("status", "pending")
          .select("id")
          .maybeSingle();
      let { data: upgraded, error } = await save();
      if (error) ({ data: upgraded, error } = await save());
      if (error) throw new DatabaseFailedError("a paid charge", error.message, "save");
      // Settled already by Takbull's notice: nothing more to do here.
      if (upgraded) await this.finalisePaidCharge(paymentId, metadata, period);
    } catch (err) {
      const reason = err instanceof Error ? err.message : "Unknown error";
      console.error("[takbull] paid, but not finished:", paymentId, reason);
      await reportEdgeError(err, "takbull-charge", { payment_id: paymentId, step: "after_paid" });
      await this.auditUnclear(metadata.tenant_id, paymentId, `Paid (${orderRef}), but not finished: ${reason}`);
    }
  }

  private async finalisePaidCharge(paymentId: string, metadata: ChargeMetadata, period: string | null): Promise<void> {
    await this.finalise(this.service, {
      tenantId: metadata.tenant_id,
      paymentRow: { id: paymentId, engagement_id: metadata.engagement_id, charge_type: metadata.charge_type },
      engagementId: metadata.engagement_id,
      chargeType: metadata.charge_type,
      billingScheduleId: metadata.billing_schedule_id,
      ...(period ? { paidForPeriod: period } : {}),
      // Takbull issues the document with the charge (CreateDocument): nothing to queue.
      skipDocumentEnqueue: true,
    });
  }

  private async auditUnclear(tenantId: string, paymentId: string, reason: string): Promise<void> {
    await this.service.from("audit_log").insert({
      tenant_id: tenantId,
      action: "payment.charge_unclear",
      entity_type: "payment",
      entity_id: paymentId,
      after_state: { provider: "takbull", reason: reason.slice(0, 200) },
    });
  }

  /**
   * Refund through Takbull (Refund), with Takbull's credit document. It needs Takbull's
   * transactionInternalNumber, which takbull-ipn stores as provider_payment_ref on settle.
   */
  async refundCharge(params: { providerPaymentRef: string; amountMinor: number }): Promise<{ providerRefundRef: string }> {
    const { data: payment, error: paymentErr } = await this.service
      .from("payments")
      .select("id, tenant_id, total_amount_minor, refund_amount_minor")
      .eq("provider_payment_ref", params.providerPaymentRef)
      .eq("provider", "takbull")
      .maybeSingle();
    // Nothing was asked of Takbull yet, so no money moved.
    if (paymentErr) throw new RefundNotMadeError("takbull", `Could not read the payment: ${paymentErr.message}`);
    if (!payment?.tenant_id) throw new RefundNotMadeError("takbull", "Payment not found for refund");
    if (!isTakbullTransactionNumber(params.providerPaymentRef)) {
      throw new ManualRefundRequiredError(
        "takbull",
        "This Takbull payment has no Takbull transaction number on record. Refund it in Takbull, " +
          "then record the refund here.",
      );
    }
    const api = await this.apiFor(payment.tenant_id as string);
    // Throws (TakbullApiError) unless Takbull answers internalCode 0.
    const result = await api.refund(buildTakbullRefund({
      transactionInternalNumber: params.providerPaymentRef,
      amountMinor: params.amountMinor,
      totalMinor: Number(payment.total_amount_minor),
      alreadyRefundedMinor: Number(payment.refund_amount_minor ?? 0),
    })).catch(async (err) => {
      // Takbull's docs don't say that a Refund answer other than internalCode 0 means nothing was
      // given back, so that alone is never a "no". It counts as one only when GetTransaction (docs:
      // statusCode 0 is an answer; status 1 approved, 3 partly refunded, 5 refunded) then says the
      // payment is still approved and untouched, and nothing had been given back before. A
      // timeout, no answer, an HTTP error or anything else stays unclear.
      if (
        err instanceof TakbullApiError && typeof err.details.code === "number" && err.details.code !== 0 &&
        err.details.httpStatus === undefined && Number(payment.refund_amount_minor ?? 0) === 0 &&
        await takbullStillUntouched(api, params.providerPaymentRef)
      ) {
        throw new RefundNotMadeError("takbull", err.message);
      }
      throw err;
    });
    const ref = result.documentId ? `takbull_doc_${result.documentId}` : `takbull_refund_${params.providerPaymentRef}_${Date.now()}`;
    return { providerRefundRef: ref };
  }

  /** Takbull notices go to the takbull-ipn function, never through handle-payment-event. */
  constructEvent(): Promise<PaymentEvent> {
    return Promise.reject(new Error("Takbull notices are handled by takbull-ipn"));
  }
}

/** Status 1 in GetTransaction's own answer: approved, with nothing refunded. */
export const TAKBULL_TRANSACTION_APPROVED = 1;

/** True only when Takbull answers clearly that the payment is approved and nothing was refunded. */
export async function takbullStillUntouched(
  api: { getTransaction(ref: string): Promise<{ statusCode: number; status?: number }> },
  transactionInternalNumber: string,
): Promise<boolean> {
  try {
    const t = await api.getTransaction(transactionInternalNumber);
    return t.statusCode === 0 && t.status === TAKBULL_TRANSACTION_APPROVED;
  } catch {
    return false;
  }
}
