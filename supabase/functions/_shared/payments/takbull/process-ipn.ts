import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import { markJobPaymentRequestPaid } from "../../jobs/mark-request-paid.ts";
import { applyBundledDocumentNotify } from "../bundled-document.ts";
import { documentKindFromTakbullType } from "../../email-dist/documentKind.js";
import { finalisePayment } from "../finalise-payment.ts";
import { auditPaymentFailed } from "../payment-audit.ts";
import { applyBillingScheduleDunningFailure } from "../apply-billing-schedule-dunning-failure.ts";
import type { TakbullApi, TakbullOrder, TakbullTransaction, TakbullValidation } from "./client.ts";
import { takbullApiForTenant } from "./index.ts";
import { takbullPaymentMethod, type TakbullIpn } from "./ipn.ts";
import { loadTakbullOrder, loadTakbullPayment, type TakbullOrderRow, type TakbullPaymentRow } from "./pending-charge.ts";
import { DatabaseFailedError, mustRead } from "../../edge-runtime/must-read.ts";
import { reportEdgeError } from "../../monitoring.ts";
import { majorToMinor } from "../../email-dist/money.js";

export type TakbullIpnResult =
  | { status: "succeeded"; paymentId: string; duplicate: boolean }
  | { status: "failed"; paymentId: string; duplicate: boolean }
  | { status: "pending"; paymentId: string }
  /** One declined try on a payment page: the payer can try again on the same page. */
  | { status: "declined_try"; paymentId: string }
  | { status: "unverified"; paymentId: string; reason: string }
  | { status: "amount_mismatch"; paymentId: string }
  | { status: "unknown_order" };

export interface TakbullIpnDeps {
  /** The studio's Takbull account for this payment; tests and the dev mock inject one. */
  apiFor?: (row: TakbullPaymentRow) => Promise<TakbullApi>;
  finalise?: typeof finalisePayment;
  now?: () => Date;
}

/**
 * GetTransaction `status` (ApiDocs, "Get Transaction"): 1 Approved · 2 Declined · 3 partially
 * refunded · 4 pending · 5 refunded · 6 failed; `statusCode` 0 is a successful transaction.
 * ValidateNotification's `orderStatus` / `tranSactionStatus` have no documented values, so they
 * are never read as paid or as failed: only GetTransaction decides.
 */
const TX_APPROVED = 1;
const TX_DECLINED = new Set([2, 6]);
/** GetTransaction `transactionType`: 10 Charge · 60 Token/J2. Anything else is not a payment. */
const TX_PAYMENT_TYPES = new Set([10, 60]);

/**
 * Pure: what Takbull's own answers say about the payment. The notice itself only names the
 * order; the validation and the transaction decide. Fails closed: anything not clearly an
 * approved charge for our amount and currency stays pending (or unverified), never paid.
 */
export function takbullOutcome(input: {
  expectedMinor: number;
  /** Our currency for the payment (ISO code). Takbull's must match when it states one. */
  expectedCurrency?: string;
  validation: TakbullValidation;
  transaction: TakbullTransaction | null;
}): "succeeded" | "failed" | "pending" | "unverified" | "amount_mismatch" {
  const { validation, transaction } = input;
  if (validation.internalCode !== 0) return "unverified";
  if (!transaction) return "pending";
  if (transaction.status !== undefined && TX_DECLINED.has(transaction.status)) return "failed";
  if (transaction.statusCode !== 0 || transaction.status !== TX_APPROVED) return "pending";
  // Refunds, cancellations, suspended deals, or no type at all are never a payment.
  if (transaction.transactionType === undefined || !TX_PAYMENT_TYPES.has(transaction.transactionType)) return "unverified";
  if (majorToMinor(Number(transaction.amount)) !== input.expectedMinor) return "amount_mismatch";
  const theirs = transaction.currency?.trim().toUpperCase();
  if (input.expectedCurrency && theirs && theirs !== input.expectedCurrency.toUpperCase()) return "amount_mismatch";
  return "succeeded";
}

/**
 * Pure: a saved-card order (ChargeToken answers with Takbull's order number, not its uniqId, so
 * we learn the uniqId only from the notice) is ours only when Takbull's own GetOrder for that
 * uniqId names our payment as its order_reference.
 */
export function takbullOrderIsOurs(order: Pick<TakbullOrder, "uniqId" | "order_reference">, uniqId: string, paymentId: string): boolean {
  return order.order_reference === paymentId && (order.uniqId === undefined || order.uniqId === uniqId);
}

/** A saved-card renewal attempt (key ends in -a<attempt>), as opposed to a page payment. */
function isTokenRenewal(order: TakbullOrderRow): boolean {
  return order.metadata.charge_type === "renewal" && /-a\d+$/.test(order.charge_key ?? "");
}

async function audit(
  service: SupabaseClient,
  row: TakbullPaymentRow,
  action: string,
  afterState: Record<string, unknown>,
): Promise<void> {
  await service.from("audit_log").insert({
    tenant_id: row.tenant_id,
    action,
    entity_type: "payment",
    entity_id: row.id,
    after_state: { provider: "takbull", ...afterState },
  });
}

async function saveCardToken(
  service: SupabaseClient,
  row: TakbullPaymentRow,
  tx: TakbullTransaction,
): Promise<void> {
  if (!tx.cardToken || !row.billing_account_id) return;
  // The card the client just paid with becomes the account's card for later months.
  await service
    .from("payment_method_tokens")
    .update({ is_default: false, revoked_at: new Date().toISOString(), updated_at: new Date().toISOString() })
    .eq("billing_account_id", row.billing_account_id)
    .eq("provider", "takbull")
    .is("revoked_at", null);
  const month = Number(tx.cardTokenExpirationMonth);
  const year = Number(tx.cardTokenExpirationYear);
  const card = {
    tenant_id: row.tenant_id,
    billing_account_id: row.billing_account_id,
    provider: "takbull",
    provider_token: tx.cardToken,
    card_brand: tx.cardtype ?? null,
    last4: tx.last4DigitsCardNumber ?? null,
    exp_month: month >= 1 && month <= 12 ? month : null,
    exp_year: Number.isFinite(year) && year > 0 ? (year < 100 ? 2000 + year : year) : null,
    is_default: true,
  };
  let { error } = await service.from("payment_method_tokens").insert(card);
  if (error) ({ error } = await service.from("payment_method_tokens").insert(card));
  if (error) {
    // The payment stands; without a saved card the next month asks the client to pay.
    console.error("[takbull-ipn] card not saved:", row.id, error.message);
    await reportEdgeError(new DatabaseFailedError("the client's card", error.message, "save"), "takbull-ipn", { payment_id: row.id });
  }
}

async function settle(
  service: SupabaseClient,
  row: TakbullPaymentRow,
  order: TakbullOrderRow,
  tx: TakbullTransaction,
  finalise: typeof finalisePayment,
): Promise<void> {
  if (row.job_payment_request_id) {
    // A project deposit / balance: the request is paid; no enrolment to activate.
    await markJobPaymentRequestPaid(service, {
      requestId: row.job_payment_request_id,
      paymentId: row.id,
      method: takbullPaymentMethod(tx.paymentMethod),
    });
    return;
  }
  await finalise(service, {
    tenantId: row.tenant_id,
    paymentRow: { id: row.id, engagement_id: row.engagement_id, charge_type: row.charge_type },
    engagementId: order.metadata.engagement_id,
    chargeType: order.metadata.charge_type,
    billingScheduleId: order.metadata.billing_schedule_id,
    // A renewal or card link pays one month: the plan moves past exactly that month.
    ...(order.paid_for_period ? { paidForPeriod: order.paid_for_period } : {}),
    // Takbull issued the document with the charge: nothing to queue.
    skipDocumentEnqueue: tx.isDocumentCreated === true,
  });
}

const NOT_FINISHED = "payment.not_finished";
const FINISHED_LATE = "payment.finished_late";

/** What follows a payment that is saved as paid: the enrolment or month it pays, and its document. */
async function finishPaid(
  service: SupabaseClient,
  row: TakbullPaymentRow,
  order: TakbullOrderRow,
  tx: TakbullTransaction,
  txNumber: string,
  finalise: typeof finalisePayment,
): Promise<void> {
  await settle(service, row, order, tx, finalise);
  if (!tx.isDocumentCreated || !tx.invoiceUniqId) return;
  // The document asked for with the charge; only a charge made before that was kept reads the setting.
  const asked = row.sale_document_kind === "receipt" || row.sale_document_kind === "tax_invoice_receipt"
    ? row.sale_document_kind
    : null;
  const { data: tenant, error: tenantError } = asked
    ? { data: null, error: null }
    : await service.from("tenants").select("takbull_document_type").eq("id", row.tenant_id).maybeSingle();
  if (tenantError) throw new DatabaseFailedError("the studio's document type", tenantError.message);
  await applyBundledDocumentNotify(service, {
    tenantId: row.tenant_id,
    providerPaymentRef: txNumber,
    externalDocumentId: tx.invoiceUniqId,
    externalDocumentNumber: tx.documentNumber != null ? String(tx.documentNumber) : undefined,
    documentKind: asked ?? documentKindFromTakbullType(tenant?.takbull_document_type),
  });
}

/** Was this paid payment left half done by an earlier notice? Then this one finishes it. */
async function leftUnfinished(service: SupabaseClient, row: TakbullPaymentRow): Promise<boolean> {
  const notes = mustRead(
    await service
      .from("audit_log")
      .select("action")
      .eq("tenant_id", row.tenant_id)
      .eq("entity_type", "payment")
      .eq("entity_id", row.id)
      .in("action", [NOT_FINISHED, FINISHED_LATE])
      .limit(100),
    "what was left to finish",
  ) ?? [];
  return notes.some((n) => n.action === NOT_FINISHED) && !notes.some((n) => n.action === FINISHED_LATE);
}

/**
 * The takbull-ipn handler. Idempotent: a notice for a settled payment changes nothing, and two
 * notices racing settle once (the status update is conditional). A notice we can't confirm with
 * Takbull leaves the payment pending; Takbull retries, and the checkout keeps waiting.
 */
export async function processTakbullIpn(
  service: SupabaseClient,
  ipn: TakbullIpn,
  deps: TakbullIpnDeps = {},
): Promise<TakbullIpnResult> {
  const row = await loadTakbullPayment(service, {
    orderReference: ipn.orderReference,
    uniqId: ipn.uniqId,
    transactionInternalNumber: ipn.transactionInternalNumber,
  });
  if (!row) return { status: "unknown_order" };
  if (row.status === "succeeded") {
    if (ipn.transactionInternalNumber === row.provider_payment_ref && await leftUnfinished(service, row)) {
      const paidOrder = await loadTakbullOrder(service, row.id);
      if (paidOrder) {
        const paidApi = await (deps.apiFor ?? ((r: TakbullPaymentRow) => takbullApiForTenant(service, r.tenant_id)))(row);
        // Read back from Takbull, as always: the notice itself decides nothing.
        const tx = await paidApi.getTransaction(row.provider_payment_ref);
        await finishPaid(service, row, paidOrder, tx, row.provider_payment_ref, deps.finalise ?? finalisePayment);
        await audit(service, row, FINISHED_LATE, {});
      }
    }
    return { status: "succeeded", paymentId: row.id, duplicate: true };
  }
  // A row marked failed by an earlier try on the same payment page can still be paid by a later
  // try (bug 26 Dec 2026: a card charged with nothing recorded). Other statuses are final.
  if (row.status !== "pending" && row.status !== "failed") return { status: "failed", paymentId: row.id, duplicate: true };

  const order = await loadTakbullOrder(service, row.id);
  if (row.status === "failed" && (!order || isTokenRenewal(order))) {
    return { status: "failed", paymentId: row.id, duplicate: true };
  }
  const uniqId = order?.uniq_id ?? ipn.uniqId;
  if (!order || !uniqId) {
    await audit(service, row, "payment.unverified_callback", { reason: "no Takbull order on our side" });
    return { status: "unverified", paymentId: row.id, reason: "no order" };
  }
  // A notice naming another order than the one we created is not ours to settle.
  if (ipn.uniqId && order.uniq_id && ipn.uniqId !== order.uniq_id) {
    await audit(service, row, "payment.unverified_callback", { reason: "order id mismatch", notice_uniq_id: ipn.uniqId });
    return { status: "unverified", paymentId: row.id, reason: "order id mismatch" };
  }

  const api = await (deps.apiFor ?? ((r: TakbullPaymentRow) => takbullApiForTenant(service, r.tenant_id)))(row);
  if (!order.uniq_id) {
    // A saved-card order: confirm with Takbull that this order is ours, then pin it.
    const takbullOrder = await api.getOrder(uniqId);
    if (!takbullOrderIsOurs(takbullOrder, uniqId, row.id)) {
      await audit(service, row, "payment.unverified_callback", { reason: "order is not this payment", notice_uniq_id: uniqId });
      return { status: "unverified", paymentId: row.id, reason: "order is not this payment" };
    }
    const { error: pinError } = await service.from("takbull_orders").update({ uniq_id: uniqId }).eq("payment_id", row.id);
    if (pinError) throw pinError;
  }
  const validation = await api.validateNotification(uniqId);
  const transaction = ipn.transactionInternalNumber ? await api.getTransaction(ipn.transactionInternalNumber) : null;
  const outcome = takbullOutcome({
    expectedMinor: row.total_amount_minor,
    expectedCurrency: row.currency,
    validation,
    transaction,
  });

  if (outcome === "unverified") {
    await audit(service, row, "payment.unverified_callback", {
      reason: validation.internalDescription ?? "not confirmed by Takbull",
      internal_code: validation.internalCode,
    });
    return { status: "unverified", paymentId: row.id, reason: validation.internalDescription ?? "not confirmed" };
  }
  if (outcome === "pending") return { status: "pending", paymentId: row.id };
  if (outcome === "amount_mismatch") {
    await audit(service, row, "payment.amount_mismatch", {
      expected_minor: row.total_amount_minor,
      expected_currency: row.currency,
      takbull_amount: transaction?.amount ?? null,
      takbull_currency: transaction?.currency ?? null,
      transaction_internal_number: ipn.transactionInternalNumber,
    });
    return { status: "amount_mismatch", paymentId: row.id };
  }
  if (outcome === "failed" && !isTokenRenewal(order)) {
    // A declined try on a payment page doesn't end the payment: the payer can try again on the
    // same page, and that try's notice must still count. Noted, nothing else changes.
    await audit(service, row, "payment.attempt_declined", {
      transaction_internal_number: ipn.transactionInternalNumber,
      status_code: ipn.statusCode,
      message: ipn.statusDescription ?? null,
    });
    return { status: "declined_try", paymentId: row.id };
  }
  if (outcome === "failed") {
    const { data: failedNow } = await service
      .from("payments")
      .update({ status: "failed" })
      .eq("id", row.id)
      .eq("status", "pending")
      .select("id")
      .maybeSingle();
    if (failedNow && isTokenRenewal(order) && order.metadata.billing_schedule_id) {
      // A monthly charge declined after all: count one failed attempt (once), like a direct decline.
      await service.from("takbull_orders").update({ charge_key: null }).eq("payment_id", row.id);
      await applyBillingScheduleDunningFailure(service, {
        billingScheduleId: order.metadata.billing_schedule_id,
        failureMessage: ipn.statusDescription ?? "Takbull: the card charge did not go through",
      });
    }
    await auditPaymentFailed(service, {
      tenantId: row.tenant_id,
      entityId: row.id,
      afterState: {
        provider_payment_ref: uniqId,
        message: ipn.statusDescription ?? null,
        engagement_id: row.engagement_id ?? "",
        payment_id: row.id,
      },
    });
    return { status: "failed", paymentId: row.id, duplicate: false };
  }

  // Succeeded, confirmed by Takbull for our amount.
  const tx = transaction as TakbullTransaction;
  const txNumber = ipn.transactionInternalNumber as string;
  const { data: upgraded, error } = await service
    .from("payments")
    .update({
      provider_payment_ref: txNumber,
      status: "succeeded",
      paid_at: (deps.now ?? (() => new Date()))().toISOString(),
      payment_method: takbullPaymentMethod(tx.paymentMethod),
    })
    .eq("id", row.id)
    .in("status", ["pending", "failed"])
    .select("id")
    .maybeSingle();
  if (error) throw error;
  // Lost the race with another notice for the same payment: that one settles.
  if (!upgraded) return { status: "succeeded", paymentId: row.id, duplicate: true };

  // The card first: whatever goes wrong after this, the next month can be charged to it.
  if (order.save_card) await saveCardToken(service, row, tx);
  const finish = () => finishPaid(service, row, order, tx, txNumber, deps.finalise ?? finalisePayment);
  try {
    await finish().catch(finish);
  } catch (err) {
    // Written down, so Takbull's next notice for this payment finishes it (see leftUnfinished).
    await audit(service, row, NOT_FINISHED, { reason: (err instanceof Error ? err.message : "Unknown error").slice(0, 200) });
    throw err;
  }
  return { status: "succeeded", paymentId: row.id, duplicate: false };
}
