import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import { takbullPaymentPageUrl, type TakbullApi, type TakbullTransaction } from "./client.ts";
import { takbullApiForPlatform } from "./index.ts";
import type { TakbullIpn } from "./ipn.ts";
import { takbullOutcome } from "./process-ipn.ts";
import {
  buildPlatformCardOrder,
  cardExpiry,
  loadStudioPayer,
  PLATFORM_CARD_CHECK_PREFIX,
  platformBillingIpnUrl,
  type PlatformIpnResult,
} from "./platform-billing.ts";
import { minorToMajor } from "../../email-dist/money.js";
import { recordHqPayment, recordHqRefund } from "./platform-hq-ledger.ts";
import { type DeclineEmail, runPlatformBilling } from "./platform-billing-charge.ts";
import { sendDeclineEmails } from "./platform-decline-send.ts";
import { studioDate } from "../../email-dist/studioTime.js";

/**
 * "Change card" for a studio's OpalSwift plan (coordinator, 23 Dec 2026): Takbull's docs only
 * describe saving a card together with a payment, so the new card pays a ₪1 check on a page of
 * OpalSwift's account, the card is saved, and the ₪1 is refunded straight away (Refund, with a
 * credit document). The old card stays in use until the new one is saved. The plan's dates,
 * interval and any cancellation are not touched. A refund that fails is tried again by the
 * daily run (up to REFUND_MAX_ATTEMPTS) and OpalSwift is alerted each time it fails.
 */
export const CARD_CHECK_AGOROT = 100;
export const REFUND_MAX_ATTEMPTS = 5;

export type StartCardCheckResult =
  | { ok: true; url: string; checkId: string; amountAgorot: number }
  | { ok: false; code: "no_plan" | "not_set_up" | "takbull_error"; message?: string };

export async function startPlatformCardCheck(
  service: SupabaseClient,
  input: { tenantId: string; returnBaseUrl: string },
  deps: { api?: TakbullApi } = {},
): Promise<StartCardCheckResult> {
  const { data: sub } = await service.from("studio_subscriptions").select("card_last4").eq("tenant_id", input.tenantId).maybeSingle();
  if (!sub?.card_last4) return { ok: false, code: "no_plan" };
  let api: TakbullApi;
  try {
    api = deps.api ?? (await takbullApiForPlatform(service));
  } catch {
    return { ok: false, code: "not_set_up" };
  }
  const { data: inserted, error } = await service
    .from("platform_card_checks")
    .insert({ tenant_id: input.tenantId, amount_agorot: CARD_CHECK_AGOROT, status: "pending" })
    .select("id")
    .single();
  if (error || !inserted?.id) throw error ?? new Error("card check not recorded");
  const checkId = inserted.id as string;
  const { payer, language } = await loadStudioPayer(service, input.tenantId);
  const base = input.returnBaseUrl.replace(/\/+$/, "");
  try {
    const settings = await api.getDocumentSettings().catch(() => ({ DefaultDocumentType: undefined }));
    const documentType = Number(settings.DefaultDocumentType) > 0 ? Number(settings.DefaultDocumentType) : undefined;
    const page = await api.getPaymentPageRedirectUrl(buildPlatformCardOrder({
      paymentId: checkId,
      amountAgorot: CARD_CHECK_AGOROT,
      language,
      payer,
      documentType,
      ipnUrl: platformBillingIpnUrl(),
      successUrl: `${base}/admin/settings/payments?plan_card=changed`,
      cancelUrl: `${base}/admin/settings/payments?plan_card=cancelled`,
      cardCheck: true,
    }));
    await service.from("platform_card_checks").update({ takbull_order_ref: page.uniqId, updated_at: new Date().toISOString() }).eq("id", checkId);
    return { ok: true, url: takbullPaymentPageUrl(page.uniqId), checkId, amountAgorot: CARD_CHECK_AGOROT };
  } catch (err) {
    const message = err instanceof Error ? err.message.slice(0, 300) : "Takbull error";
    await service.from("platform_card_checks").update({ status: "failed", updated_at: new Date().toISOString() }).eq("id", checkId);
    return { ok: false, code: "takbull_error", message };
  }
}

interface CardCheckRow {
  id: string;
  tenant_id: string;
  amount_agorot: number;
  status: string;
  takbull_order_ref: string | null;
  takbull_transaction_id: string | null;
  refund_status: string;
  refund_attempts: number;
}
const COLS = "id, tenant_id, amount_agorot, status, takbull_order_ref, takbull_transaction_id, refund_status, refund_attempts";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function loadCardCheck(service: SupabaseClient, ipn: TakbullIpn): Promise<CardCheckRow | null> {
  const ref = ipn.orderReference?.startsWith(PLATFORM_CARD_CHECK_PREFIX) ? ipn.orderReference.slice(PLATFORM_CARD_CHECK_PREFIX.length) : null;
  if (ref && UUID.test(ref)) {
    const { data } = await service.from("platform_card_checks").select(COLS).eq("id", ref).maybeSingle();
    if (data) return data as CardCheckRow;
  }
  if (ipn.uniqId) {
    const { data } = await service.from("platform_card_checks").select(COLS).eq("takbull_order_ref", ipn.uniqId).maybeSingle();
    if (data) return data as CardCheckRow;
  }
  return null;
}

export type RefundAlert = (input: { tenantId: string; checkId: string; attempts: number; message: string; final: boolean }) => Promise<void>;

/** Refunds a paid card check in full; records the outcome and alerts OpalSwift when it fails. */
export async function refundCardCheck(
  service: SupabaseClient,
  api: TakbullApi,
  row: Pick<CardCheckRow, "id" | "tenant_id" | "amount_agorot" | "takbull_transaction_id" | "refund_attempts">,
  alert?: RefundAlert,
): Promise<boolean> {
  const attempts = (Number(row.refund_attempts) || 0) + 1;
  const now = new Date().toISOString();
  try {
    if (!row.takbull_transaction_id) throw new Error("no transaction to refund");
    await api.refund({
      RefundType: 2,
      RefundAmount: minorToMajor(row.amount_agorot),
      TransactionInternalNumber: row.takbull_transaction_id,
      Comments: "OpalSwift card check",
    });
    await recordHqRefund(service, {
      studioTenantId: row.tenant_id,
      originalRef: row.takbull_transaction_id,
      amountAgorot: row.amount_agorot,
      refundRef: `refund_${row.takbull_transaction_id}`,
      description: "OpalSwift card check refunded",
    });
    await service.from("platform_card_checks")
      .update({ refund_status: "refunded", refund_attempts: attempts, refund_error: null, refunded_at: now, updated_at: now })
      .eq("id", row.id);
    return true;
  } catch (err) {
    const message = err instanceof Error ? err.message.slice(0, 300) : "refund failed";
    await service.from("platform_card_checks")
      .update({ refund_status: "failed", refund_attempts: attempts, refund_error: message, updated_at: now })
      .eq("id", row.id);
    console.error("platform card check: refund failed", row.id, message);
    await alert?.({ tenantId: row.tenant_id, checkId: row.id, attempts, message, final: attempts >= REFUND_MAX_ATTEMPTS }).catch((e) =>
      console.error("platform card check: alert failed", e)
    );
    return false;
  }
}

/** The payment notice for a card check: confirmed with Takbull, then the card saved and the ₪1 refunded. */
export async function processCardCheckIpn(
  service: SupabaseClient,
  ipn: TakbullIpn,
  deps: { api?: TakbullApi; now?: () => Date; alert?: RefundAlert; notifyDeclined?: (email: DeclineEmail) => Promise<void> } = {},
): Promise<PlatformIpnResult> {
  const row = await loadCardCheck(service, ipn);
  if (!row) return { status: "unknown_order" };
  if (row.status === "succeeded") return { status: "succeeded", paymentId: row.id, duplicate: true };
  if (row.status !== "pending") return { status: "failed", paymentId: row.id, duplicate: true };
  const uniqId = row.takbull_order_ref ?? ipn.uniqId;
  if (!uniqId) return { status: "unverified", paymentId: row.id, reason: "no order" };
  if (ipn.uniqId && row.takbull_order_ref && ipn.uniqId !== row.takbull_order_ref) {
    return { status: "unverified", paymentId: row.id, reason: "order id mismatch" };
  }
  const api = deps.api ?? (await takbullApiForPlatform(service));
  const validation = await api.validateNotification(uniqId);
  const transaction = ipn.transactionInternalNumber ? await api.getTransaction(ipn.transactionInternalNumber) : null;
  const outcome = takbullOutcome({ expectedMinor: row.amount_agorot, expectedCurrency: "ILS", validation, transaction });
  const nowIso = (deps.now ?? (() => new Date()))().toISOString();
  if (outcome === "unverified") return { status: "unverified", paymentId: row.id, reason: validation.internalDescription ?? "not confirmed" };
  if (outcome === "pending") return { status: "pending", paymentId: row.id };
  if (outcome === "amount_mismatch") return { status: "amount_mismatch", paymentId: row.id };
  if (outcome === "failed") {
    await service.from("platform_card_checks").update({ status: "failed", updated_at: nowIso }).eq("id", row.id).eq("status", "pending");
    return { status: "failed", paymentId: row.id, duplicate: false };
  }
  const tx = transaction as TakbullTransaction;
  const { data: upgraded, error } = await service
    .from("platform_card_checks")
    .update({ status: "succeeded", takbull_transaction_id: ipn.transactionInternalNumber, updated_at: nowIso })
    .eq("id", row.id)
    .eq("status", "pending")
    .select("id")
    .maybeSingle();
  if (error) throw error;
  if (!upgraded) return { status: "succeeded", paymentId: row.id, duplicate: true };
  await recordHqPayment(service, {
    studioTenantId: row.tenant_id,
    chargeType: "adjustment",
    amountAgorot: row.amount_agorot,
    description: "OpalSwift card check (refunded straight away)",
    providerRef: ipn.transactionInternalNumber as string,
    documentId: tx.invoiceUniqId ?? null,
    documentNumber: tx.documentNumber != null ? String(tx.documentNumber) : null,
    paidAt: nowIso,
  });
  // A payment already due (a declined card, or a studio paused for not paying) is charged on the
  // new card straight away, so the studio opens at once (owner, 31 Dec 2026: "the outstanding bill
  // needs to be paid right away to unlock the studio"). Read before the save, which resets the tries.
  const { data: dueSub, error: dueError } = await service
    .from("studio_subscriptions")
    .select("next_charge_on")
    .eq("tenant_id", row.tenant_id)
    .maybeSingle();
  // Not known is not "nothing owed": the card is saved, and the next daily run charges it once (newCardSinceLastTry).
  if (dueError) console.error("platform card check: could not read what is owed", row.tenant_id, dueError.message);
  const today = studioDate((deps.now ?? (() => new Date()))());
  const owedNow = !dueError && typeof dueSub?.next_charge_on === "string" && dueSub.next_charge_on <= today;
  // The new card replaces the old one only now; dates, plan and a cancellation stay as they are.
  let saved = false;
  if (tx.cardToken) {
    const { error: saveError } = await service.rpc("save_studio_card_token", {
      p_tenant_id: row.tenant_id,
      p_token: tx.cardToken,
      p_last4: tx.last4DigitsCardNumber ?? null,
      p_expiry: cardExpiry(tx),
      p_next_charge_on: null,
      p_billing_interval: null,
      p_setup_included: null,
    });
    if (saveError) console.error("platform card check: card not saved", row.id, saveError.message);
    else saved = true;
  }
  await refundCardCheck(service, api, { ...row, takbull_transaction_id: ipn.transactionInternalNumber ?? null }, deps.alert);
  if (saved && owedNow) {
    // One period at most (nextChargeAfterPayment). owedOnly: past the retry days (a plan that ended
    // unpaid has used its tries, and the new card is a new try), but only a period due now, read
    // again in the run. Safe twice: a period with a payment that went through,
    // or one with no answer yet, is never charged again (chargeStudio). Only a payment opens it.
    const notifyDeclined = deps.notifyDeclined ?? ((email: DeclineEmail) => sendDeclineEmails(service, email));
    await runPlatformBilling(service, { tenantId: row.tenant_id, owedOnly: true }, { api, now: deps.now, notifyDeclined }).catch((e) =>
      console.error("platform card check: charge after the new card failed", row.tenant_id, e instanceof Error ? e.message : e)
    );
  }
  return { status: "succeeded", paymentId: row.id, duplicate: false };
}

/** Daily: tries again every card check whose refund failed, up to REFUND_MAX_ATTEMPTS. */
export async function retryCardCheckRefunds(
  service: SupabaseClient,
  deps: { api?: TakbullApi; alert?: RefundAlert } = {},
): Promise<{ refunded: number; failed: number }> {
  const { data } = await service
    .from("platform_card_checks")
    .select(COLS)
    .eq("status", "succeeded")
    .eq("refund_status", "failed")
    .lt("refund_attempts", REFUND_MAX_ATTEMPTS);
  const rows = (data ?? []) as CardCheckRow[];
  if (!rows.length) return { refunded: 0, failed: 0 };
  const api = deps.api ?? (await takbullApiForPlatform(service));
  let refunded = 0, failed = 0;
  for (const row of rows) {
    if (await refundCardCheck(service, api, row, deps.alert)) refunded += 1;
    else failed += 1;
  }
  return { refunded, failed };
}
