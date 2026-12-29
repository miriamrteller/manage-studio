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
 * said to be returned when it wasn't.
 */
export async function refundBooking(
  service: SupabaseClient,
  params: { tenantId: string; engagementId: string; reason: string },
): Promise<BookingRefund> {
  const { data } = await service
    .from("payments")
    .select("*")
    .eq("tenant_id", params.tenantId)
    .eq("engagement_id", params.engagementId)
    .in("status", [...REFUNDABLE_PAYMENT_STATUSES])
    .neq("charge_type", "refund");
  const out: BookingRefund = { refundedMinor: 0, currency: null, leftForStudioMinor: 0 };
  for (const row of data ?? []) {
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
