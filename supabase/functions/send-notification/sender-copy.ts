/**
 * After a Notifications email goes out, the admin who sent it gets one copy
 * at their own login email, so they can see exactly what their clients got.
 *
 * No copy when nothing was sent, when the admin has no email, or when the
 * admin was already one of the recipients (they got it then).
 */
import { normaliseBlastEmail } from "./blast-selection.ts";
import type { Language } from "../_shared/email-dist/i18n/languages.js";
import { copy } from "../_shared/email-dist/i18n/copy.js";

export function senderCopyAddress(
  senderEmail: string | null | undefined,
  recipientEmails: string[],
  sent: number,
): string | null {
  if (sent < 1 || !senderEmail?.trim()) return null;
  const own = normaliseBlastEmail(senderEmail);
  if (recipientEmails.some((email) => normaliseBlastEmail(email) === own)) return null;
  return senderEmail.trim();
}

/** The line at the top of the copy, in the studio's email language. */
export function senderCopyNote(language: Language, sent: number): string {
  return copy(language, "sender_copy.note", { count: sent });
}
