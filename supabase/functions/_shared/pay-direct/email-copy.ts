/**
 * Email to the studio when a client sends a payment screenshot from a payment page
 * (/pay/:token or the enrolment pay step). Pure, plain text: the announcement layout
 * escapes it.
 */
import type { Language } from "../email-dist/i18n/languages.js";
import { copy, copyIn } from "../email-dist/i18n/copy.js";

export function buildStudioPaymentProofEmail(i: {
  language: Language;
  clientName: string;
  /** What the payment is for: the request's label or the class / booking name. */
  what: string;
  totalFormatted: string;
  /** e.g. "by Bit" / "בביט"; empty when not known. */
  payHow: string;
  /** Admin page with the screenshot. */
  proofsUrl: string;
}): { subject: string; body: string } {
  const t = copyIn(i.language);
  const vars = { client: i.clientName, how: i.payHow ? ` ${i.payHow}` : "", what: i.what, total: i.totalFormatted, url: i.proofsUrl };
  return { subject: t("pay_direct.studio_proof.subject", vars), body: t("pay_direct.studio_proof.body", vars) };
}

/**
 * Last line of every screenshot reminder: it may reach someone who already paid, or by mistake.
 * Shared with the photo shop reminder.
 */
export function proofReminderEnding(language: Language): string {
  return copy(language, "pay_direct.reminder_ending");
}

/**
 * To the client, at 1, 3 and 7 days: Bit / bank transfer were on offer on their payment page
 * and no screenshot has come yet (owner, 23 Nov 2026). Never says anything is blocked.
 */
export function buildClientPaymentProofReminderEmail(i: {
  language: Language;
  studioName: string;
  /** What the payment is for: the request's label or the class / booking name. */
  what: string;
  /** Empty when not known. */
  totalFormatted: string;
  /** The studio's ways, one paragraph each (payDirectWaysText). */
  ways: string;
  payUrl: string;
  /** The studio's own words (emailTexts payment_proof_reminder): they replace our opening. */
  words?: { message: string; signoff: string } | null;
}): { subject: string; body: string } {
  const t = copyIn(i.language);
  const about = [i.what, i.totalFormatted].filter(Boolean).join(", ");
  const message = i.words?.message?.trim();
  const signoff = i.words?.signoff?.trim();
  return {
    subject: t("pay_direct.reminder.subject", { studio: i.studioName }),
    body:
      (message
        ? message + (about ? "\n\n" + t("pay_direct.reminder.for", { about }) : "")
        : t("pay_direct.reminder.opening", { about: about ? ` (${about})` : "" })) + "\n\n" +
      (i.ways ? copy(i.language, "pay_direct.ways_if_unpaid", { ways: i.ways }) + "\n\n" : "") +
      copy(i.language, "pay_direct.send_screenshot", { url: i.payUrl }) + "\n\n" +
      proofReminderEnding(i.language) +
      (signoff ? "\n\n" + signoff : ""),
  };
}
