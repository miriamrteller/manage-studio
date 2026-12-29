import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import { activateInitialEngagement } from "./payments/finalise-payment.ts";
import { sendAppointmentConfirmationEmails } from "./send-appointment-confirmation-emails.ts";
import { syncBookingEventInsert } from "./sync-booking-event.ts";
import { bookingTotalMinor } from "./email-dist/packageBooking.js";

export type ConfirmFreeResult = "confirmed" | "already" | "not_free" | "time_gone" | "not_found";

/**
 * Confirms a booking that costs nothing (a free code, or a package at 0): the same steps a payment
 * takes, without a payment, a receipt or a card. The price is worked out again here, so nobody can
 * confirm a booking that still has something to pay.
 */
export async function confirmFreeBooking(
  service: SupabaseClient,
  params: { tenantId: string; engagementId: string },
): Promise<ConfirmFreeResult> {
  const { data: engagement } = await service
    .from("engagements")
    .select("id, status, offering_id, booked_starts_at, discount_minor, first_discount_minor, discount_lines, own_monthly_minor, coupon_id")
    .eq("id", params.engagementId)
    .eq("tenant_id", params.tenantId)
    .maybeSingle();
  if (!engagement?.booked_starts_at) return "not_found";
  if (engagement.status === "active" || engagement.status === "pending_waiver") return "already";
  if (engagement.status !== "pending_payment") return "time_gone";

  const { data: offering } = await service
    .from("offerings")
    .select("price_minor, offering_type")
    .eq("id", engagement.offering_id)
    .maybeSingle();
  if (offering?.offering_type !== "appointment") return "not_free";
  if (bookingTotalMinor(offering.price_minor as number, engagement) !== 0) return "not_free";

  const { status, waiverDeadline, skipped } = await activateInitialEngagement(service, params.tenantId, params.engagementId);
  if (skipped) return "time_gone";

  await service.from("audit_log").insert({
    tenant_id: params.tenantId,
    action: "booking.confirmed_free",
    entity_type: "engagement",
    entity_id: params.engagementId,
    after_state: { coupon_id: engagement.coupon_id ?? null },
  });
  // Booked is booked: an email that can't be built or sent never says otherwise.
  try {
    await sendAppointmentConfirmationEmails(service, {
      tenantId: params.tenantId,
      paymentId: null,
      engagementId: params.engagementId,
      engagementStatus: status,
      waiverDeadline,
    });
  } catch (err) {
    console.error("[confirm-free-booking] emails:", err instanceof Error ? err.message : err);
  }
  await syncBookingEventInsert(service, params.tenantId, params.engagementId);
  return "confirmed";
}
