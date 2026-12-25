/**
 * The studio's alert when automatic class emails could not go out (owner, 2 Dec 2026), in the
 * studio's language. Pure, plain text: the announcement layout escapes it. The plural form
 * (one, two, other) comes from the count (copy()).
 */
import { copyIn } from "./email-dist/i18n/copy.js";
import type { Language } from "./email-dist/i18n/languages.js";

export function classEmailsNotSentText(language: Language, failed: number): { subject: string; body: string } {
  const t = copyIn(language);
  return {
    subject: t("class_emails_not_sent.subject", { count: failed }),
    body: t("class_emails_not_sent.body", { count: failed }),
  };
}
