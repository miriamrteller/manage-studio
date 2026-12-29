import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import { z } from "npm:zod@4.6.7";
import { RECEIPT_COMMENT_MAX } from "../email-dist/receiptComment.js";

/** A receipt's comment as the studio left it; emptied = the wording it starts with. */
export const RECEIPT_COMMENT = z.string().trim().max(RECEIPT_COMMENT_MAX);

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
  /** What the receipt says it is for, as the form showed it. Left out: the wording it starts with. */
  receipt_comment: RECEIPT_COMMENT.optional(),
};

export interface ReceiptEmailsInput {
  email_client?: boolean;
  email_studio?: boolean;
  client_cannot_get_it?: boolean;
  make_receipt?: boolean;
  receipt_comment?: string;
}

/** Pure: the payment's own columns. Set as the payment is saved, before its receipt is asked for. */
export function receiptEmailColumns(input: ReceiptEmailsInput): {
  document_send_after_issue: boolean;
  document_copy_to_studio: boolean;
  receipt_later: boolean;
  document_comment?: string;
} {
  const later = input.make_receipt === false;
  return {
    // Made later: the client is emailed only when the studio sends it.
    document_send_after_issue: !later && input.email_client !== false && input.client_cannot_get_it !== true,
    document_copy_to_studio: true,
    // enqueueDocument asks for no receipt while this is on; Make receipt turns it off.
    receipt_later: later,
    ...(input.receipt_comment ? { document_comment: input.receipt_comment } : {}),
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
