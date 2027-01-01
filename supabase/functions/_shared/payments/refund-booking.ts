import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import { REFUNDABLE_PAYMENT_STATUSES, refundMovedNoMoney, refundPayment } from "./refund-payment.ts";
import { claimRefundKey, settleRefundKey } from "./record-request-key.ts";

/** The only bookings OpalSwift gives money back for by itself, and why each was cancelled. */
export const AUTO_REFUND_REASONS = ["client_cancelled", "unpaid_released", "slot_taken_on_payment"] as const;

export interface BookingRefund {
  /** Given back now, in the payments' currency. */
  refundedMinor: number;
  currency: string | null;
  /** Still has to be given back by the studio (cash, or a provider that can't refund by itself). */
  leftForStudioMinor: number;
  /**
   * Part of leftForStudioMinor that may already have gone back: the payment provider was asked
   * before, or its answer was unclear, or the refund was made but not saved. Never asked again by
   * itself; the studio is told to check before giving anything back.
   */
  uncertainMinor: number;
}

/**
 * Gives back everything paid for a booking. What can't go back by itself (money recorded by hand,
 * a provider with no refunds, a refused refund) is counted, so the studio is told to do it: never
 * said to be returned when it wasn't. A set-up call that already came off an OpalSwift plan payment
 * has been given back that way, so it isn't given back again.
 */
export async function refundBooking(
  service: SupabaseClient,
  params: { tenantId: string; engagementId: string; reason: string },
): Promise<BookingRefund> {
  const out: BookingRefund = { refundedMinor: 0, currency: null, leftForStudioMinor: 0, uncertainMinor: 0 };

  // Only a booking that reads cleanly and was cancelled for one of these reasons. A failed read is
  // never "nothing to check": it throws, and nothing is given back.
  const { data: booking, error: bookingErr } = await service
    .from("engagements")
    .select("status, cancellation_reason")
    .eq("id", params.engagementId)
    .eq("tenant_id", params.tenantId)
    .maybeSingle();
  if (bookingErr) throw new Error(`Could not read the booking to give back: ${bookingErr.message}`);
  if (
    booking?.status !== "cancelled" ||
    !(AUTO_REFUND_REASONS as readonly string[]).includes(booking.cancellation_reason as string)
  ) {
    console.error("[refund-booking] not a booking to give back by itself:", params.engagementId, booking?.status);
    return out;
  }

  // ok(no-limit): one booking's own payments, a few at most; every one must count.
  const { data, error: paidErr } = await service
    .from("payments")
    .select("*")
    .eq("tenant_id", params.tenantId)
    .eq("engagement_id", params.engagementId)
    .in("status", [...REFUNDABLE_PAYMENT_STATUSES])
    .neq("charge_type", "refund");
  if (paidErr) throw new Error(`Could not read what was paid: ${paidErr.message}`);
  const { data: cameOff, error: cameOffErr } = await service
    .from("platform_payments")
    .select("setup_call_payment_id")
    .in("setup_call_payment_id", (data ?? []).map((row) => row.id as string))
    .eq("status", "succeeded");
  if (cameOffErr) throw new Error(`Could not read the plan payments: ${cameOffErr.message}`);
  const usedForPlan = new Set((cameOff ?? []).map((row) => row.setup_call_payment_id as string));
  for (const row of data ?? []) {
    if (usedForPlan.has(row.id as string)) continue;
    const left = Number(row.total_amount_minor ?? 0) - Number(row.refund_amount_minor ?? 0);
    if (left <= 0) continue;
    out.currency = (row.currency as string | null) ?? out.currency;
    if (row.provider === "manual" || !row.provider_payment_ref) {
      out.leftForStudioMinor += left;
      continue;
    }
    // Once per payment, ever: its key (the payment's own id, the same one a full refund from the
    // studio's Refund button uses) is claimed before the provider is asked. Two notices at once, or
    // a try after a lost answer or a failed save, find the claim and never ask again.
    const key = row.id as string;
    const claim = await claimRefundKey(service, { tenantId: params.tenantId, key, originalPaymentId: key });
    if (!claim.claimed) {
      // Given back and saved already.
      if (claim.state === "done") {
        out.refundedMinor += left;
        continue;
      }
      // Being given back right now, or tried before with an unclear answer: may have gone back.
      out.leftForStudioMinor += left;
      out.uncertainMinor += left;
      continue;
    }
    // Read again now the claim is held, so a refund that finished since the first read (the
    // studio's own) is counted, and the amount comes from now.
    const { data: now, error: nowErr } = await service
      .from("payments")
      .select("*")
      .eq("id", key)
      .eq("tenant_id", params.tenantId)
      .maybeSingle();
    if (nowErr || !now) {
      // Nothing was asked of the provider: the claim is freed for a later try, and it throws.
      await settleRefundKey(service, { tenantId: params.tenantId, key, outcome: "free" });
      throw new Error(`Could not read the payment again: ${nowErr?.message ?? "not found"}`);
    }
    const leftNow = Number(now.total_amount_minor ?? 0) - Number(now.refund_amount_minor ?? 0);
    if (leftNow <= 0) {
      // Given back meanwhile, by someone else: nothing to do, and nothing was asked.
      await settleRefundKey(service, { tenantId: params.tenantId, key, outcome: "free" });
      continue;
    }
    if (!(REFUNDABLE_PAYMENT_STATUSES as readonly string[]).includes(now.status as string)) {
      // Money is still there but the payment is no longer refundable: never "nothing to give back".
      // Nothing was asked of the provider; the studio is told it is still to sort out.
      await settleRefundKey(service, { tenantId: params.tenantId, key, outcome: "free" });
      out.leftForStudioMinor += leftNow;
      continue;
    }
    const result = await refundPayment(service, now, { reason: params.reason, actorUserId: null, requestKey: key });
    const nothingMoved = refundMovedNoMoney(result);
    await settleRefundKey(service, {
      tenantId: params.tenantId,
      key,
      outcome: result.ok || (!result.ok && result.error === "already_recorded") ? "done" : nothingMoved ? "free" : "unsure",
      paymentId: result.ok ? result.refundPaymentId : undefined,
    });
    if (result.ok) {
      out.refundedMinor += result.amountMinor;
    } else if (result.error === "already_recorded") {
      out.refundedMinor += leftNow;
    } else {
      console.error("[refund-booking]", params.engagementId, row.id, "message" in result ? result.message : result.error);
      out.leftForStudioMinor += leftNow;
      if (!nothingMoved) out.uncertainMinor += leftNow;
    }
  }
  return out;
}
