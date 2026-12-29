import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import { z } from "npm:zod@4.6.7";

/**
 * "When it's saved, the receipt is made. Send it now?" on every place a payment is recorded
 * (owner, 29 Dec 2026): whether the client is emailed the receipt once the invoicing service has
 * made it. Left out (a page opened before this) = yes. The studio always gets its own copy.
 */
export const RECEIPT_EMAILS_SHAPE = {
  /** "Email to client". */
  email_client: z.boolean().optional(),
  /** Sent only by a page opened before 29 Dec 2026's fix; the studio's copy always goes. */
  email_studio: z.boolean().optional(),
  /** This client has no email, or gets no receipts: not emailed this time, and not how the studio likes it. */
  client_cannot_get_it: z.boolean().optional(),
  /**
   * "Make it now" (true) or "Make it later" (false) (owner, 29 Dec 2026: recording a payment and
   * making its receipt are separate). Left out (a page opened before this, or a studio without the
   * release yet) = now, as before.
   */
  make_receipt: z.boolean().optional(),
};

export interface ReceiptEmailsInput {
  email_client?: boolean;
  email_studio?: boolean;
  client_cannot_get_it?: boolean;
  make_receipt?: boolean;
}

/** Pure: the payment's own columns. Set as the payment is saved, before its receipt is asked for. */
export function receiptEmailColumns(input: ReceiptEmailsInput): {
  document_send_after_issue: boolean;
  document_copy_to_studio: boolean;
  receipt_later: boolean;
} {
  const later = input.make_receipt === false;
  return {
    // Made later: the client is emailed only when the studio sends it.
    document_send_after_issue: !later && input.email_client !== false && input.client_cannot_get_it !== true,
    document_copy_to_studio: true,
    // enqueueDocument asks for no receipt while this is on; Make receipt turns it off.
    receipt_later: later,
  };
}

/** The box starts the same way next time. Never fails the payment: it is already saved. */
export async function rememberReceiptEmails(
  service: SupabaseClient,
  tenantId: string,
  input: ReceiptEmailsInput,
): Promise<void> {
  const update: Record<string, boolean> = {};
  if (input.email_client !== undefined) update.receipt_email_client = input.email_client;
  if (input.make_receipt !== undefined) update.receipt_make_now = input.make_receipt;
  if (Object.keys(update).length === 0) return;
  const { error } = await service.from("tenants").update(update).eq("id", tenantId);
  if (error) console.error("[rememberReceiptEmails] failed", tenantId, error.message);
}
