/**
 * The client's address, phone and business number for a receipt (owner, 30 Dec 2026). The database
 * has the one rule for which ones it gets (receipt_details_of): for a child, the parent's. Never log
 * them: the number may be an ID number.
 */
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import { type ClientReceiptDetails, parseClientReceiptDetails } from "./email-dist/clientReceiptDetails.js";

/** Throws when they can't be read: a receipt is final, so it is tried again rather than made without them. */
export async function receiptDetailsOf(
  service: SupabaseClient,
  params: { tenantId: string; personId: string },
): Promise<ClientReceiptDetails | null> {
  const { data, error } = await service.rpc("receipt_details_of", {
    p_tenant_id: params.tenantId,
    p_person_id: params.personId,
  });
  if (error) throw error;
  return parseClientReceiptDetails(data);
}

/** The same as a card is charged: nothing may block a payment, so when they can't be read it goes on without. */
export async function receiptDetailsForCharge(
  service: SupabaseClient,
  params: { tenantId: string; personId: string },
): Promise<ClientReceiptDetails | null> {
  try {
    return await receiptDetailsOf(service, params);
  } catch (err) {
    console.error("[receipt-details] could not be read, the payment goes on without them", err instanceof Error ? err.message : "unknown error");
    return null;
  }
}
