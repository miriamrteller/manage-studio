import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import { UNPAID_RELEASED } from "./email-dist/bookingChange.js";
import { studioTakesCards } from "./payments/card-offered.ts";
import { syncBookingEventDelete } from "./sync-booking-event.ts";

/**
 * Cancels a booking whose hold ended unpaid, only at a package where the studio chose "If they
 * don't pay in time, let the time go". True when the time is free again.
 *
 * Kept (false) when the studio takes no card online, when the client told us they are paying
 * another way (a screenshot, cash, cheque), or when anything was paid.
 */
export async function letUnpaidTimeGo(
  service: SupabaseClient,
  params: { tenantId: string; engagementId: string },
): Promise<boolean> {
  const { data: engagement } = await service
    .from("engagements")
    .select("id, status, offering_id, payment_received_at")
    .eq("id", params.engagementId)
    .eq("tenant_id", params.tenantId)
    .maybeSingle();
  if (engagement?.status !== "pending_payment" || engagement.payment_received_at) return false;
  const { data: offering } = await service
    .from("offerings")
    .select("release_unpaid")
    .eq("id", engagement.offering_id)
    .maybeSingle();
  if (offering?.release_unpaid !== true) return false;

  const [cards, { data: proof }, { data: paid }] = await Promise.all([
    studioTakesCards(service, params.tenantId, { kind: "checkout" }),
    service.from("client_payment_proofs").select("id, pay_method, proof_path").eq("engagement_id", params.engagementId).limit(5),
    service.from("payments").select("id").eq("engagement_id", params.engagementId).eq("status", "succeeded").limit(1),
  ]);
  if (!cards || (paid ?? []).length > 0) return false;
  if ((proof ?? []).some((row) => row.pay_method || row.proof_path)) return false;

  const now = new Date().toISOString();
  const { data: changed } = await service
    .from("engagements")
    .update({ status: "cancelled", cancelled_at: now, cancellation_reason: UNPAID_RELEASED, updated_at: now })
    .eq("id", params.engagementId)
    .eq("status", "pending_payment")
    .select("id");
  if (!changed || changed.length === 0) return false;
  await syncBookingEventDelete(service, params.tenantId, params.engagementId);
  await service.from("audit_log").insert({
    tenant_id: params.tenantId,
    action: "booking.unpaid_time_let_go",
    entity_type: "engagement",
    entity_id: params.engagementId,
    after_state: { cancellation_reason: UNPAID_RELEASED },
  });
  return true;
}
