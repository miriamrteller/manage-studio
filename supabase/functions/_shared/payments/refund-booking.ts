import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import { REFUNDABLE_PAYMENT_STATUSES, refundPayment } from "./refund-payment.ts";

export interface BookingRefund {
  /** Given back now, in the payments' currency. */
  refundedMinor: number;
  currency: string | null;
  /** Still has to be given back by the studio (cash, or a provider that can't refund by itself). */
  leftForStudioMinor: number;
}

/**
 * Gives back everything paid for a booking. What can't go back by itself (money recorded by hand,
 * a provider with no refunds, a refused refund) is counted, so the studio is told to do it: never
 * said to be returned when it wasn't. A set-up call that already came off an OpalSwift plan payment
 * has been given back that way, so it isn't given back again.
 */
export async function refundBooking(
  service: SupabaseClient,
  params: { tenantId: string; engagementId: string; reason: string; failOnReadError?: boolean },
): Promise<BookingRefund> {
  const { data, error: paidErr } = await service
    .from("payments")
    .select("*")
    .eq("tenant_id", params.tenantId)
    .eq("engagement_id", params.engagementId)
    .in("status", [...REFUNDABLE_PAYMENT_STATUSES])
    .neq("charge_type", "refund");
  // A failed read is never "nothing was paid". Callers that can try again ask to be told.
  if (paidErr && params.failOnReadError) throw new Error(`Could not read what was paid: ${paidErr.message}`);
  const out: BookingRefund = { refundedMinor: 0, currency: null, leftForStudioMinor: 0 };
  const { data: cameOff, error: cameOffErr } = await service
    .from("platform_payments")
    .select("setup_call_payment_id")
    .in("setup_call_payment_id", (data ?? []).map((row) => row.id as string))
    .eq("status", "succeeded");
  if (cameOffErr && params.failOnReadError) throw new Error(`Could not read the plan payments: ${cameOffErr.message}`);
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
    const result = await refundPayment(service, row, { reason: params.reason, actorUserId: null });
    if (result.ok) out.refundedMinor += result.amountMinor;
    else {
      console.error("[refund-booking]", params.engagementId, row.id, "message" in result ? result.message : result.error);
      out.leftForStudioMinor += left;
    }
  }
  return out;
}
