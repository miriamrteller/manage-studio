import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import { z } from "npm:zod@4.6.7";

/**
 * One press of Save records one payment (bug 29 Dec 2026: the same cash payment was recorded
 * twice, 28 seconds apart, and each got its own receipt).
 *
 * The "Record a payment" forms send `request_key`, a key they keep until something in the form
 * changes. Every way of recording a payment by hand (record-payment: standalone, first payment,
 * month, part of a month; record-job-payment) puts it on the payment it makes
 * (payments.record_request_key, unique per studio). The same key again means the same payment:
 * the one already recorded is returned, and nothing new is saved, queued or sent.
 */
export const REQUEST_KEY_SHAPE = {
  request_key: z.string().guid().optional(),
};

/** The column to add to a payment insert. */
export function requestKeyColumn(key: string | undefined): { record_request_key?: string } {
  return key ? { record_request_key: key } : {};
}

/** The payment this studio already recorded with this key, if any. */
export async function alreadyRecorded(
  service: SupabaseClient,
  tenantId: string,
  key: string | undefined,
): Promise<string | null> {
  if (!key) return null;
  const { data } = await service
    .from("payments")
    .select("id")
    .eq("tenant_id", tenantId)
    .eq("record_request_key", key)
    .maybeSingle();
  return (data?.id as string | undefined) ?? null;
}

/** A second save with the same key lost the race at the database (two presses at once). */
export function isRequestKeyClash(error: { code?: string; message?: string } | null | undefined): boolean {
  return error?.code === "23505" && /record_request_key/.test(error.message ?? "");
}

/**
 * Refunds call the payment provider before the refund row is saved, so the key is claimed
 * first (refund_request_claims), before any money moves. Two presses at the same instant: the
 * second finds the claim and gives nothing back.
 */
export type RefundClaim =
  | { claimed: true }
  | { claimed: false; state: "working" | "done" | "unsure"; paymentId: string | null };

export async function claimRefundKey(
  service: SupabaseClient,
  params: { tenantId: string; key: string; originalPaymentId: string },
): Promise<RefundClaim> {
  const { error } = await service.from("refund_request_claims").insert({
    tenant_id: params.tenantId,
    request_key: params.key,
    original_payment_id: params.originalPaymentId,
  });
  if (!error) return { claimed: true };
  if (error.code !== "23505") throw new Error(`refund claim failed: ${error.message}`);
  const { data } = await service
    .from("refund_request_claims")
    .select("state, payment_id")
    .eq("tenant_id", params.tenantId)
    .eq("request_key", params.key)
    .maybeSingle();
  return {
    claimed: false,
    state: ((data?.state as string | undefined) ?? "working") as "working" | "done" | "unsure",
    paymentId: (data?.payment_id as string | null | undefined) ?? null,
  };
}

/** After the refund: done (with its row), unsure (never tried again by itself), or freed (nothing moved). */
export async function settleRefundKey(
  service: SupabaseClient,
  params: { tenantId: string; key: string; outcome: "done" | "unsure" | "free"; paymentId?: string },
): Promise<void> {
  const q = service.from("refund_request_claims");
  if (params.outcome === "free") {
    await q.delete().eq("tenant_id", params.tenantId).eq("request_key", params.key);
    return;
  }
  await q
    .update({ state: params.outcome, payment_id: params.paymentId ?? null, updated_at: new Date().toISOString() })
    .eq("tenant_id", params.tenantId)
    .eq("request_key", params.key);
}
