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

/**
 * A refund sent with no key of its own (an older screen, or a tab still open on the old version):
 * a key made from the payment, the amount and what had been given back before. The same press
 * again, or two at once, makes the same key, so it is claimed once; a second part refund started
 * on purpose after the first one finished has a new "given back before", so a new key.
 */
export async function derivedRefundKey(paymentId: string, amountMinor: number, refundedBeforeMinor: number): Promise<string> {
  const bytes = new Uint8Array(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`refund:${paymentId}:${amountMinor}:${refundedBeforeMinor}`)),
  ).slice(0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x50; // shaped as a name-based UUID
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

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
  const { data, error } = await service
    .from("payments")
    .select("id")
    .eq("tenant_id", tenantId)
    .eq("record_request_key", key)
    .maybeSingle();
  // Not being able to look is never "not recorded yet": that could record or refund it twice.
  if (error) throw new Error(`Could not check whether this was recorded before: ${error.message}`);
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
  | { claimed: false; state: "working" | "done" | "unsure"; paymentId: string | null }
  /** Another refund of the same payment (another key) is being made right now. */
  | { claimed: false; state: "busy"; paymentId: null };

/**
 * Longer than any Edge Function can run: a 'working' claim this old was never finished (the
 * function stopped), so whether its money moved is unclear.
 */
export const STALE_REFUND_CLAIM_MS = 10 * 60_000;

function isOneWorkingClash(error: { code?: string; message?: string }): boolean {
  return error.code === "23505" && /one_working_per_payment/.test(error.message ?? "");
}

export async function claimRefundKey(
  service: SupabaseClient,
  params: { tenantId: string; key: string; originalPaymentId: string; byHand?: boolean },
  now: Date = new Date(),
): Promise<RefundClaim> {
  const insert = () =>
    service.from("refund_request_claims").insert({
      tenant_id: params.tenantId,
      request_key: params.key,
      original_payment_id: params.originalPaymentId,
      // Recorded by hand: no provider is asked (stuck-refunds words its email to fit).
      by_hand: params.byHand === true,
    });
  let { error } = await insert();
  if (error && isOneWorkingClash(error)) {
    // One refund of a payment at a time. A claim left 'working' by a run that stopped is marked
    // unsure (its money may have moved, so the studio checks), and then this refund may start.
    const { data: stale, error: staleErr } = await service
      .from("refund_request_claims")
      .update({ state: "unsure", updated_at: now.toISOString() })
      .eq("tenant_id", params.tenantId)
      .eq("original_payment_id", params.originalPaymentId)
      .eq("state", "working")
      .lt("created_at", new Date(now.getTime() - STALE_REFUND_CLAIM_MS).toISOString())
      .select("request_key");
    if (staleErr) throw new Error(`refund claim failed: ${staleErr.message}`);
    if ((stale ?? []).length === 0) return { claimed: false, state: "busy", paymentId: null };
    ({ error } = await insert());
    if (error && isOneWorkingClash(error)) return { claimed: false, state: "busy", paymentId: null };
  }
  if (!error) return { claimed: true };
  if (error.code !== "23505") throw new Error(`refund claim failed: ${error.message}`);
  const { data, error: readErr } = await service
    .from("refund_request_claims")
    .select("state, payment_id")
    .eq("tenant_id", params.tenantId)
    .eq("request_key", params.key)
    .maybeSingle();
  // Not being able to look is never "free to refund": it counts as being made.
  if (readErr) throw new Error(`refund claim failed: ${readErr.message}`);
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
): Promise<boolean> {
  const q = service.from("refund_request_claims");
  const { error } = params.outcome === "free"
    ? await q.delete().eq("tenant_id", params.tenantId).eq("request_key", params.key)
    : await q
      .update({ state: params.outcome, payment_id: params.paymentId ?? null, updated_at: new Date().toISOString() })
      .eq("tenant_id", params.tenantId)
      .eq("request_key", params.key);
  // Never silent. The claim stays 'working', so nothing is refunded twice: the same key is never
  // asked again, and after STALE_REFUND_CLAIM_MS it counts as unsure (the studio checks).
  if (error) console.error("[refund-claim] could not save the refund's outcome:", error.message, params.outcome);
  return !error;
}
