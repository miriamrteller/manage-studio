import { z } from "npm:zod@4.6.7";
import { handleOptions, jsonResponse, internalError } from "../_shared/edge-runtime/cors.ts";
import { createServiceClient, requireAuthUser } from "../_shared/edge-runtime/supabase.ts";
import { refundPayment } from "../_shared/payments/refund-payment.ts";
import { withMonitoring } from "../_shared/monitoring.ts";
import { alreadyRecorded, REQUEST_KEY_SHAPE } from "../_shared/payments/record-request-key.ts";

const ProcessRefundBodySchema = z.object({
  payment_id: z.string().guid(),
  amount_minor: z.number().int().positive().optional(),
  reason: z.string().max(500).optional(),
  /**
   * Record a refund the admin already made outside the platform (YPay has no
   * refund API; cash handed back). Skips the provider call; still writes the
   * refund ledger row, audit_log (approved_by) and queues the credit note.
   */
  manual: z.boolean().optional(),
  ...REQUEST_KEY_SHAPE,
});

Deno.serve(withMonitoring("process-refund", async (req) => {
  const options = handleOptions(req);
  if (options) return options;

  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }

  const auth = await requireAuthUser(req);
  if ("error" in auth) {
    return jsonResponse({ error: auth.error }, auth.status);
  }

  let body: z.infer<typeof ProcessRefundBodySchema>;
  try {
    body = ProcessRefundBodySchema.parse(await req.json());
  } catch {
    return jsonResponse({ error: "Invalid request body" }, 400);
  }

  const service = createServiceClient();
  const { data: profile } = await service
    .from("user_profiles")
    .select("tenant_id, role")
    .eq("id", auth.user.id)
    .single();

  if (!profile?.tenant_id || !Array.isArray(profile.role) || !profile.role.includes("tenant_admin")) {
    return jsonResponse({ error: "tenant_admin role required" }, 403);
  }

  const tenantId = profile.tenant_id as string;

  // The refund button pressed again for the same refund (or a retry): the refund already made,
  // never a second refund and credit note. Two part refunds started on purpose have their own keys.
  const earlier = await alreadyRecorded(service, tenantId, body.request_key);
  if (earlier) return jsonResponse({ ok: true, refundPaymentId: earlier, alreadyRecorded: true });

  const { data: original, error: paymentError } = await service
    .from("payments")
    .select("*")
    .eq("id", body.payment_id)
    .eq("tenant_id", tenantId)
    .single();

  if (paymentError || !original) {
    return jsonResponse({ error: "Payment not found" }, 404);
  }

  const result = await refundPayment(service, original, {
    amountMinor: body.amount_minor,
    reason: body.reason ?? null,
    manual: body.manual === true,
    actorUserId: auth.user.id,
    requestKey: body.request_key,
  });
  if (!result.ok) {
    if (result.error === "already_recorded") {
      return jsonResponse({ ok: true, refundPaymentId: await alreadyRecorded(service, tenantId, body.request_key), alreadyRecorded: true });
    }
    if (result.error === "not_refundable") return jsonResponse({ error: "Payment is not refundable" }, 409);
    if (result.error === "invalid_amount") return jsonResponse({ error: "Invalid refund amount" }, 400);
    // No refund API for this provider: tell the modal to offer "record a refund made in the
    // provider's dashboard" (manual) instead of a dead end.
    if (result.error === "manual_required") {
      return jsonResponse({ error: result.message, code: result.code, provider: result.provider }, 422);
    }
    // Surface the provider's message (e.g. Grow's same-day full-refund constraint) so the
    // refund modal can show it instead of a generic 500.
    if (result.error === "provider") return jsonResponse({ error: result.message }, 422);
    return internalError("process-refund", "message" in result ? result.message : result.error);
  }

  return jsonResponse({ ok: true, refundPaymentId: result.refundPaymentId });
}));
