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
