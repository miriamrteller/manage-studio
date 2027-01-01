import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import { DatabaseFailedError } from "../../edge-runtime/must-read.ts";
import { reportEdgeError } from "../../monitoring.ts";

/** Takbull answered "paid" to a saved-card charge: its order, the amount charged, and when. */
export interface TakbullPaidAnswer {
  orderRef: string;
  amountMinor: number;
  paidAt: string;
}

/**
 * Keeps Takbull's "paid" answer with the charge attempt (takbull_orders, which only the server
 * writes), before the payment is saved. If saving the payment then fails, the next run finishes it
 * from this answer. Never throws: the card was charged, and nothing may look like a decline.
 */
export async function saveTakbullPaidAnswer(
  service: SupabaseClient,
  tenantId: string,
  paymentId: string,
  answer: TakbullPaidAnswer,
): Promise<void> {
  const { error } = await service
    .from("takbull_orders")
    .update({ paid_order_ref: answer.orderRef, paid_amount_minor: answer.amountMinor, paid_at: answer.paidAt })
    .eq("tenant_id", tenantId)
    .eq("payment_id", paymentId)
    .is("paid_order_ref", null);
  if (error) {
    console.error("[takbull] could not keep the paid answer:", paymentId, error.message);
    await reportEdgeError(new Error(error.message), "takbull-charge", { payment_id: paymentId, step: "keep_paid_answer" });
  }
}

/**
 * Takbull's kept "paid" answer for a charge attempt we couldn't save, or null. Only from
 * takbull_orders, never from a note, and only while the amount charged is still the payment's
 * amount. A failed read throws, so that plan's run stops and charges nothing.
 */
export async function findTakbullPaidAnswer(
  service: SupabaseClient,
  tenantId: string,
  paymentId: string,
): Promise<TakbullPaidAnswer | null> {
  const { data: order, error } = await service
    .from("takbull_orders")
    .select("paid_order_ref, paid_amount_minor, paid_at")
    .eq("tenant_id", tenantId)
    .eq("payment_id", paymentId)
    .maybeSingle();
  if (error) throw new DatabaseFailedError("Takbull's answer for an earlier charge", error.message);
  const orderRef = order?.paid_order_ref as string | null | undefined;
  const amountMinor = Number(order?.paid_amount_minor);
  if (!orderRef || !Number.isInteger(amountMinor) || amountMinor <= 0 || !order?.paid_at) return null;

  const { data: payment, error: paymentError } = await service
    .from("payments")
    .select("total_amount_minor")
    .eq("tenant_id", tenantId)
    .eq("id", paymentId)
    .maybeSingle();
  if (paymentError) throw new DatabaseFailedError("the earlier payment", paymentError.message);
  if (Number(payment?.total_amount_minor) !== amountMinor) return null;
  return { orderRef, amountMinor, paidAt: order.paid_at as string };
}

/**
 * A saved-card charge whose result we couldn't finish (payment.charge_unclear), for the studio's
 * email (unclear-charges.ts). charged: Takbull answered "paid". Nothing is ever decided about money
 * from this note. Never throws (it sits beside a charge); a failed write is logged and reported.
 */
export async function noteTakbullChargeUnclear(
  service: SupabaseClient,
  tenantId: string,
  paymentId: string,
  reason: string,
  charged = false,
): Promise<void> {
  const { error } = await service.from("audit_log").insert({
    tenant_id: tenantId,
    action: "payment.charge_unclear",
    entity_type: "payment",
    entity_id: paymentId,
    after_state: { provider: "takbull", reason: reason.slice(0, 200), ...(charged ? { charged: true } : {}) },
  });
  if (error) {
    console.error("[takbull] could not note an unclear charge:", paymentId, error.message);
    await reportEdgeError(new Error(error.message), "takbull-charge", { payment_id: paymentId, step: "note_unclear" });
  }
}
