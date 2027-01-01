import { z } from "npm:zod@4.6.7";
import { handleOptions, jsonResponse, internalError } from "../_shared/edge-runtime/cors.ts";
import { createServiceClient, requireAuthUser } from "../_shared/edge-runtime/supabase.ts";
import { refundMovedNoMoney, refundPayment } from "../_shared/payments/refund-payment.ts";
import { withMonitoring } from "../_shared/monitoring.ts";
import { alreadyRecorded, claimRefundKey, derivedRefundKey, REQUEST_KEY_SHAPE, settleRefundKey } from "../_shared/payments/record-request-key.ts";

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

  const readPayment = () =>
    service
      .from("payments")
      .select("*")
      .eq("id", body.payment_id)
      .eq("tenant_id", tenantId)
      .single();
  const { data: first, error: paymentError } = await readPayment();

  if (paymentError || !first) {
    return jsonResponse({ error: "Payment not found" }, 404);
  }

  // Every refund is claimed by a key before any money moves. A refund of everything left sent
  // without one: the payment's own id, the same one OpalSwift uses when it gives a payment back by
  // itself (refund-booking.ts). A part refund sent without one (an older screen or tab): a key made
  // from the payment, the amount and what had gone back before (derivedRefundKey).
  const key = body.request_key ??
    (body.amount_minor == null
      ? (first.id as string)
      : await derivedRefundKey(first.id as string, body.amount_minor, Number(first.refund_amount_minor ?? 0)));

  // The refund button pressed again for the same refund (or a retry): the refund already made,
  // never a second refund and credit note. Two part refunds started on purpose have their own keys.
  const earlier = await alreadyRecorded(service, tenantId, key);
  if (earlier) return jsonResponse({ ok: true, refundPaymentId: earlier, alreadyRecorded: true });

  // Claim the key before any money moves: a second press at the same instant finds the claim
  // and gives nothing back. An unclear answer from the provider is never tried again by itself.
  const claim = await claimRefundKey(service, { tenantId, key, originalPaymentId: first.id as string });
  if (!claim.claimed) {
    // Another refund of this payment (OpalSwift's own, or another window) is being made now.
    if (claim.state === "busy") {
      return jsonResponse({ error: "Another refund of this payment is being made", code: "refund_busy" }, 409);
    }
    if (claim.state === "done" && claim.paymentId) {
      return jsonResponse({ ok: true, refundPaymentId: claim.paymentId, alreadyRecorded: true });
    }
    return jsonResponse({ error: "This refund may already have been made", code: "refund_unsure" }, 409);
  }

  // Read again now the claim is held: what was given back before may have changed since the first
  // read (another refund that just finished), and the amounts must come from now.
  const { data: original, error: againErr } = await readPayment();
  if (againErr || !original) {
    // Nothing was asked of the provider: the claim is freed, so the same refund can be pressed again.
    await settleRefundKey(service, { tenantId, key, outcome: "free" });
    return internalError("process-refund", `Could not read the payment again: ${againErr?.message ?? "not found"}`);
  }

  const result = await refundPayment(service, original, {
    amountMinor: body.amount_minor,
    reason: body.reason ?? null,
    manual: body.manual === true,
    actorUserId: auth.user.id,
    requestKey: key,
  });
  // A clear "no" moved no money, so the same refund may be pressed again; a provider error or a
  // refund made but not saved is unclear, and stays claimed.
  const nothingMoved = refundMovedNoMoney(result);
  await settleRefundKey(service, {
    tenantId,
    key,
    outcome: result.ok ? "done" : nothingMoved ? "free" : result.error === "already_recorded" ? "done" : "unsure",
    paymentId: result.ok ? result.refundPaymentId : undefined,
  });
  if (!result.ok) {
    if (result.error === "already_recorded") {
      return jsonResponse({ ok: true, refundPaymentId: await alreadyRecorded(service, tenantId, key), alreadyRecorded: true });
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
    if (result.error === "provider" || result.error === "refused") return jsonResponse({ error: result.message }, 422);
    return internalError("process-refund", "message" in result ? result.message : result.error);
  }

  return jsonResponse({
    ok: true,
    refundPaymentId: result.refundPaymentId,
    ...(result.documentNotIssued ? { documentNotIssued: result.documentNotIssued } : {}),
  });
}));
