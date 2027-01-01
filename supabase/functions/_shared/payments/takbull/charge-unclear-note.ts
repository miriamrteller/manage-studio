import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import { DatabaseFailedError } from "../../edge-runtime/must-read.ts";

/** Takbull said paid (the card WAS charged), but we couldn't save it: its order and when. */
export interface TakbullPaidAnswer {
  orderRef: string;
  paidAt: string;
}

/**
 * A saved-card charge whose result we couldn't finish (payment.charge_unclear). With `paid`, Takbull
 * answered "paid" (charged: true): the next run finishes saving it from this note, and the studio
 * is told it was charged. Without it, nothing is known, and it is never saved as paid.
 */
export async function noteTakbullChargeUnclear(
  service: SupabaseClient,
  tenantId: string,
  paymentId: string,
  reason: string,
  paid?: TakbullPaidAnswer,
): Promise<void> {
  await service.from("audit_log").insert({
    tenant_id: tenantId,
    action: "payment.charge_unclear",
    entity_type: "payment",
    entity_id: paymentId,
    after_state: {
      provider: "takbull",
      reason: reason.slice(0, 200),
      ...(paid ? { charged: true, order_ref: paid.orderRef, paid_at: paid.paidAt } : {}),
    },
  });
}

/**
 * Takbull's own "paid" answer for an attempt we couldn't save, as noteTakbullChargeUnclear wrote it.
 * Null when there is none: an attempt with no clear answer is never saved as paid. A failed read
 * throws, so the run stops for this plan and charges nothing.
 */
export async function findTakbullPaidAnswer(
  service: SupabaseClient,
  tenantId: string,
  paymentId: string,
): Promise<TakbullPaidAnswer | null> {
  const { data, error } = await service
    .from("audit_log")
    .select("after_state, created_at")
    .eq("tenant_id", tenantId)
    .eq("entity_type", "payment")
    .eq("entity_id", paymentId)
    .eq("action", "payment.charge_unclear")
    .order("created_at", { ascending: true })
    .limit(50); // one note per try of this one attempt; the first paid one is enough
  if (error) throw new DatabaseFailedError("Takbull's answer for an earlier charge", error.message);
  for (const row of data ?? []) {
    const state = row.after_state as { charged?: unknown; order_ref?: unknown; paid_at?: unknown } | null;
    if (state?.charged !== true || typeof state.order_ref !== "string" || !state.order_ref) continue;
    return { orderRef: state.order_ref, paidAt: typeof state.paid_at === "string" ? state.paid_at : (row.created_at as string) };
  }
  return null;
}
