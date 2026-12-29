import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import { cleanOwnWays, OWN_WAY_ID_PATTERN, PAY_WAYS_COLUMNS } from "../email-dist/paymentMethods.js";

/** The id of one of the studio's own ways, as Record a payment sends it with method 'other'. */
export const OWN_WAY_ID = OWN_WAY_ID_PATTERN;

/**
 * The name to keep on a payment recorded by hand (payments.payment_method_name): for 'other',
 * the studio's own way it was paid by ("Zelle"), read from the studio's ways (stored once, in
 * tenant_pay_ways.own_ways). null for every other method. undefined when 'other' names no way
 * the studio has: the request is refused, never recorded as a nameless "other".
 */
export async function recordedMethodName(
  service: SupabaseClient,
  tenantId: string,
  method: string,
  ownWay: string | undefined,
): Promise<string | null | undefined> {
  if (method !== "other") return null;
  if (!ownWay) return undefined;
  const { data } = await service.from("tenant_pay_ways").select(PAY_WAYS_COLUMNS).eq("tenant_id", tenantId).maybeSingle();
  return cleanOwnWays(data?.own_ways).find((w) => w.id === ownWay)?.name ?? undefined;
}
