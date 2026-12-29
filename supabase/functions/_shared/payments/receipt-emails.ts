import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import { z } from "npm:zod@4.6.7";

/**
 * "When it's saved, the receipt is made. Send it now?" on every place a payment is recorded
 * (owner, 29 Dec 2026): who is emailed the receipt once the invoicing service has made it.
 * Left out (a page opened before this) = both, as always.
 */
export const RECEIPT_EMAILS_SHAPE = {
  /** "Email to client". */
  email_client: z.boolean().optional(),
  /** "Email to me": the studio's own copy. */
  email_studio: z.boolean().optional(),
  /** This client has no email, or gets no receipts: not emailed this time, and not how the studio likes it. */
  client_cannot_get_it: z.boolean().optional(),
};

export interface ReceiptEmailsInput {
  email_client?: boolean;
  email_studio?: boolean;
  client_cannot_get_it?: boolean;
}

/** Pure: the payment's own columns. Set as the payment is saved, before its receipt is asked for. */
export function receiptEmailColumns(input: ReceiptEmailsInput): {
  document_send_after_issue: boolean;
  document_copy_to_studio: boolean;
} {
  return {
    document_send_after_issue: input.email_client !== false && input.client_cannot_get_it !== true,
    document_copy_to_studio: input.email_studio !== false,
  };
}

/** The boxes start the same way next time. Never fails the payment: it is already saved. */
export async function rememberReceiptEmails(
  service: SupabaseClient,
  tenantId: string,
  input: ReceiptEmailsInput,
): Promise<void> {
  const chosen = {
    ...(input.email_client === undefined ? {} : { receipt_email_client: input.email_client }),
    ...(input.email_studio === undefined ? {} : { receipt_email_studio: input.email_studio }),
  };
  if (Object.keys(chosen).length === 0) return;
  const { error } = await service.from("tenants").update(chosen).eq("id", tenantId);
  if (error) console.error("[rememberReceiptEmails] failed", tenantId, error.message);
}
