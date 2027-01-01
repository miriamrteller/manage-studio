/**
 * One press of Refund (process-refund), after the caller's studio and role are known. Kept apart
 * from the Edge Function so its behaviour can be tested with a fake database
 * (apps/web/src/__tests__/process-refund-presses.test.ts).
 *
 * Every refund is claimed by a key before any money moves (refund_request_claims), and the
 * payment is read again once the claim is held, so the amounts come from now.
 */
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import { refundMovedNoMoney, refundPayment } from "./refund-payment.ts";
import { alreadyRecorded, claimRefundKey, settleRefundKey } from "./record-request-key.ts";

export interface RefundPress {
  payment_id: string;
  amount_minor?: number;
  reason?: string;
  manual?: boolean;
  request_key?: string;
}

/** The answer for the screen, or "internal" (logged; the person sees the usual error). */
export type RefundAnswer =
  | { status: number; body: Record<string, unknown> }
  | { internal: string };

/** Sent back when a part refund comes with no key of its own (a page open from before 29 Dec). */
export const REFRESH_MESSAGE = "Please refresh the page and try again";
/** The payment changed between the press and now (another refund finished a moment ago). */
export const CHANGED_MESSAGE = "This payment changed a moment ago. Please check it and try again";

export async function processRefundRequest(
  service: SupabaseClient,
  ctx: { tenantId: string; userId: string },
  body: RefundPress,
): Promise<RefundAnswer> {
  const { tenantId } = ctx;
  const readPayment = () =>
    service
      .from("payments")
      .select("*")
      .eq("id", body.payment_id)
      .eq("tenant_id", tenantId)
      .single();
  const { data: first, error: paymentError } = await readPayment();
  if (paymentError || !first) return { status: 404, body: { error: "Payment not found" } };

  // Every refund is claimed by a key. A refund of everything left may come without one: its key
  // is the payment's own id, the same one OpalSwift uses when it gives a payment back by itself
  // (refund-booking.ts). A part refund must bring its own (every screen sends one since 29 Dec):
  // without it a repeated press can't be told from a second part refund, so it is refused, kindly.
  if (body.amount_minor != null && !body.request_key) {
    return { status: 400, body: { error: REFRESH_MESSAGE, code: "refund_needs_key" } };
  }
  const key = body.request_key ?? (first.id as string);

  // The refund button pressed again for the same refund (or a retry): the refund already made,
  // never a second refund and credit note. Two part refunds started on purpose have their own keys.
  const earlier = await alreadyRecorded(service, tenantId, key);
  if (earlier) return { status: 200, body: { ok: true, refundPaymentId: earlier, alreadyRecorded: true } };

  // Claim the key before any money moves: a second press at the same instant finds the claim
  // and gives nothing back. An unclear answer from the provider is never tried again by itself.
  const claim = await claimRefundKey(service, { tenantId, key, originalPaymentId: first.id as string, byHand: body.manual === true });
  if (!claim.claimed) {
    // Another refund of this payment (OpalSwift's own, or another window) is being made now.
    if (claim.state === "busy") {
      return { status: 409, body: { error: "Another refund of this payment is being made", code: "refund_busy" } };
    }
    if (claim.state === "done" && claim.paymentId) {
      return { status: 200, body: { ok: true, refundPaymentId: claim.paymentId, alreadyRecorded: true } };
    }
    return { status: 409, body: { error: "This refund may already have been made", code: "refund_unsure" } };
  }

  // Read again now the claim is held: what was given back before may have changed since the first
  // read (another refund that just finished), and the amounts must come from now.
  const { data: original, error: againErr } = await readPayment();
  if (againErr || !original) {
    // Nothing was asked of the provider: the claim is freed, so the same refund can be pressed again.
    await settleRefundKey(service, { tenantId, key, outcome: "free" });
    return { internal: `Could not read the payment again: ${againErr?.message ?? "not found"}` };
  }
  const changed = Number(original.refund_amount_minor ?? 0) !== Number(first.refund_amount_minor ?? 0) ||
    original.status !== first.status;

  const result = await refundPayment(service, original, {
    amountMinor: body.amount_minor,
    reason: body.reason ?? null,
    manual: body.manual === true,
    actorUserId: ctx.userId,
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
      return { status: 200, body: { ok: true, refundPaymentId: await alreadyRecorded(service, tenantId, key), alreadyRecorded: true } };
    }
    // Another refund finished between the press and now: say so, not "not refundable" or a bad amount.
    if (changed && (result.error === "not_refundable" || result.error === "invalid_amount")) {
      return { status: 409, body: { error: CHANGED_MESSAGE, code: "payment_changed" } };
    }
    if (result.error === "not_refundable") return { status: 409, body: { error: "Payment is not refundable" } };
    if (result.error === "invalid_amount") return { status: 400, body: { error: "Invalid refund amount" } };
    // No refund API for this provider: tell the modal to offer "record a refund made in the
    // provider's dashboard" (manual) instead of a dead end.
    if (result.error === "manual_required") {
      return { status: 422, body: { error: result.message, code: result.code, provider: result.provider } };
    }
    // Surface the provider's message (e.g. Grow's same-day full-refund constraint) so the
    // refund modal can show it instead of a generic 500.
    if (result.error === "provider" || result.error === "refused") return { status: 422, body: { error: result.message } };
    // The money may have moved (e.g. made but not saved): the studio is told to check, never a
    // plain "something went wrong" that invites a second press.
    if (!nothingMoved) {
      console.error("[process-refund] unclear:", "message" in result ? result.message : result.error);
      return { status: 409, body: { error: "This refund may already have been made", code: "refund_unsure" } };
    }
    return { internal: "message" in result ? result.message : result.error };
  }

  return {
    status: 200,
    body: {
      ok: true,
      refundPaymentId: result.refundPaymentId,
      ...(result.documentNotIssued ? { documentNotIssued: result.documentNotIssued } : {}),
    },
  };
}
