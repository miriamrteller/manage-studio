import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import { recordHqPayment } from "./platform-hq-ledger.ts";
import { founderPriceAtCharge, nextChargeAfterPayment, nextPaymentDay, savedPlanCharge, type PlanInterval } from "../../email-dist/platformPlan.js";
import { studioDate } from "../../email-dist/studioTime.js";

/** Our order reference for a platform payment (pb_<platform_payments.id>). */
export const PLATFORM_ORDER_PREFIX = "pb_";

/** The subscription fields that decide the plan after a saved-card charge. */
export interface PlanAfterChargeInput {
  billing_interval?: PlanInterval | null;
  pending_interval?: PlanInterval | null;
  monthly_amount_agorot: number | null;
  joining_price_until?: string | null;
  /** A founder price: what comes after it is the owner's choice (founderPriceAtCharge). */
  founder_price_ask?: boolean | null;
  next_price_agorot?: number | null;
  next_price_months?: number | null;
  next_price_ask?: boolean | null;
  next_price_told_for?: string | null;
}

/** The subscription columns planAfterCharge reads, for a select. */
export const PLAN_AFTER_CHARGE_COLUMNS =
  "billing_interval, pending_interval, monthly_amount_agorot, joining_price_until, founder_price_ask, next_price_agorot, next_price_months, next_price_ask, next_price_told_for";

/** Clears a founder's chosen next price once it has started (or the normal price has). */
const CLEARED_NEXT_PRICE = {
  next_price_agorot: null,
  next_price_months: null,
  next_price_ask: false,
  next_price_set: false,
  next_price_told_for: null,
  next_price_resend: false,
  owner_asked_for: null,
};

/**
 * Pure: the plan after a saved-card charge for the period starting on chargeDay. A waiting
 * switch to yearly (or back) takes effect, and a launch offer whose months are over gives way
 * to the normal price. The charge and a later payment notice both use this, so they agree.
 */
export function planAfterCharge(sub: PlanAfterChargeInput, chargeDay: string, chargedInterval?: PlanInterval | null) {
  const plan = savedPlanCharge({
    billingInterval: sub.billing_interval ?? null,
    pendingInterval: sub.pending_interval ?? null,
    monthlyAmountAgorot: sub.monthly_amount_agorot,
    joiningPriceUntil: sub.joining_price_until ?? null,
  }, chargeDay);
  // A notice arrives after the charge: the interval charged is the one on the payment.
  const interval: PlanInterval = chargedInterval ?? plan.interval;
  // A founder price ending: the next price the founder was told, never one they weren't.
  const founder = interval === "month"
    ? founderPriceAtCharge({
      monthlyAmountAgorot: sub.monthly_amount_agorot,
      joiningPriceUntil: sub.joining_price_until ?? null,
      founderPriceAsk: sub.founder_price_ask === true,
      nextPrice: { agorot: sub.next_price_agorot ?? null, months: sub.next_price_months ?? null, ask: sub.next_price_ask === true },
      nextPriceToldFor: sub.next_price_told_for ?? null,
    }, chargeDay)
    : null;
  if (founder) {
    return {
      interval,
      overrideAgorot: founder.overrideAgorot,
      next: nextPaymentDay(chargeDay, interval),
      switched: {
        billing_interval: interval,
        pending_interval: null,
        monthly_amount_agorot: founder.monthlyAmountAgorot,
        joining_price_until: founder.joiningPriceUntil,
        founder_price_ask: founder.founderPriceAsk,
        ...(founder.clearNext ? CLEARED_NEXT_PRICE : {}),
      },
    };
  }
  return {
    interval,
    overrideAgorot: plan.overrideAgorot,
    next: nextPaymentDay(chargeDay, interval),
    switched: {
      billing_interval: interval,
      pending_interval: null,
      ...(plan.joiningEnded ? { monthly_amount_agorot: null, joining_price_until: null, founder_price_ask: false } : {}),
    },
  };
}

/**
 * Marks one saved-card plan charge paid, once, and moves the studio's plan past that period.
 * The only place this happens: the charge itself (Takbull answered "completed") and a later
 * payment notice (Takbull's answer was unclear, the notice confirms it) both call it.
 *
 * Bug repeat-charge-notice-refused (27 Dec 2026): a charge left pending by an unclear answer
 * could never be settled by its notice, so a charged studio stayed unpaid. Returns false when
 * the payment was no longer pending (already settled by the other path).
 */
export async function settleSavedPlanCharge(
  service: SupabaseClient,
  p: {
    paymentId: string;
    tenantId: string;
    periodStart: string;
    amountAgorot: number;
    plan: ReturnType<typeof planAfterCharge>;
    orderRef: string | null;
    documentId: string | null;
    documentNumber?: string | null;
    transactionNumber?: string | null;
    nowIso: string;
  },
): Promise<boolean> {
  const { data: settled, error } = await service
    .from("platform_payments")
    .update({
      status: "succeeded",
      ...(p.orderRef ? { takbull_order_ref: p.orderRef } : {}),
      ...(p.documentId ? { document_url: p.documentId } : {}),
      ...(p.transactionNumber ? { takbull_transaction_id: p.transactionNumber } : {}),
      // An unclear answer blocked the month (error_code unclear_status): settled, it no longer does.
      error_code: null,
      error_message: null,
      updated_at: p.nowIso,
    })
    .eq("id", p.paymentId)
    .eq("status", "pending")
    .select("id")
    .maybeSingle();
  if (error) throw error;
  if (!settled) return false;

  // Only from the period this charge paid for: a later run may already have moved it on.
  // Never a second overdue period: back from a pause, the next charge is a period after today.
  const next = nextChargeAfterPayment(p.plan.next, studioDate(new Date(p.nowIso)), p.plan.interval);
  const { error: subError } = await service
    .from("studio_subscriptions")
    .update({
      next_charge_on: next,
      paid_through: next,
      failed_attempts: 0,
      last_failed_at: null,
      ...p.plan.switched,
      updated_at: p.nowIso,
    })
    .eq("tenant_id", p.tenantId)
    .eq("next_charge_on", p.periodStart);
  if (subError) throw subError;

  await recordHqPayment(service, {
    studioTenantId: p.tenantId,
    chargeType: "renewal",
    amountAgorot: p.amountAgorot,
    description: p.plan.interval === "year" ? "OpalSwift yearly plan" : "OpalSwift monthly plan",
    providerRef: p.orderRef ? `takbull_order_${p.orderRef}` : `${PLATFORM_ORDER_PREFIX}${p.paymentId}`,
    documentId: p.documentId,
    documentNumber: p.documentNumber ?? null,
    paidAt: p.nowIso,
  });
  return true;
}
