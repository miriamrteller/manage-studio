import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import { AlreadyChargedError } from "../already-charged.ts";
import type { ChargeParams, ChargeResult } from "../types.ts";
import { GROW_TIMEOUT_MS } from "../providers/refund-answers.ts";
import { growAmountFromMinor } from "./amount.ts";
import { toGrowCustomFields } from "./metadata.ts";

/**
 * A renewal on the saved card (createTransactionWithToken), confirmed later by Grow's notice.
 *
 * No clear answer (no answer in time, a lost connection, a gateway error, an answer we can't
 * read): the card may have been charged. That is never a failed payment to try again: it throws
 * AlreadyChargedError, and the payment stays waiting for Grow's notice (GrowPaymentProvider.createCharge).
 */
/** No clear answer from Grow: the card may have been charged (an AlreadyChargedError, never tried again). */
export class GrowChargeUnclearError extends AlreadyChargedError {
  constructor(message: string) {
    super(message);
    this.name = "GrowChargeUnclearError";
  }
}

export async function chargeGrowSavedCard(
  base: string,
  creds: { pageCode: string; userId: string; apiKey: string; invoiceLicenseNumber: string | null },
  params: ChargeParams,
): Promise<ChargeResult> {
  const unclear = (why: string) =>
    new GrowChargeUnclearError(`Grow gave no clear answer (${why}): payment ${params.idempotencyKey} waits for Grow's notice`);
  let res: Response;
  try {
    res = await fetch(`${base}/createTransactionWithToken`, {
      signal: AbortSignal.timeout(GROW_TIMEOUT_MS),
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        pageCode: creds.pageCode,
        userId: creds.userId,
        apiKey: creds.apiKey,
        token: params.savedToken,
        sum: growAmountFromMinor(params.amountMinor),
        description: params.lineItem.name,
        transactionUniqueIdentifier: params.idempotencyKey,
        // Same as the payment page: tax ID passed through, no VAT type.
        ...(creds.invoiceLicenseNumber ? { "pageField[invoiceLicenseNumber]": creds.invoiceLicenseNumber } : {}),
        ...toGrowCustomFields(params.metadata),
      }),
    });
  } catch (err) {
    throw unclear(err instanceof Error ? err.name : "no answer");
  }
  if (res.status >= 500) throw unclear(`HTTP ${res.status}`);
  let json: { status?: number; err?: { message?: string } };
  try {
    json = (await res.json()) as typeof json;
  } catch {
    throw unclear("an answer we couldn't read");
  }
  if (!res.ok || json.status !== 1) throw new Error(json.err?.message ?? "Grow token charge failed");
  return { providerPaymentRef: params.idempotencyKey, pendingWebhook: true };
}

/** The same note Takbull writes for a charge with no clear answer (payment.charge_unclear). */
export async function noteGrowChargeUnclear(
  service: SupabaseClient,
  tenantId: string,
  paymentId: string,
  err: GrowChargeUnclearError,
): Promise<void> {
  const { error } = await service.from("audit_log").insert({
    tenant_id: tenantId,
    action: "payment.charge_unclear",
    entity_type: "payment",
    entity_id: paymentId,
    after_state: { provider: "grow", reason: err.message.slice(0, 200) },
  });
  if (error) console.error("[grow] could not note an unclear charge:", error.message, paymentId);
}
