/**
 * The emails about a held booking time (expire-scheduling-holds): the reminder
 * before the hold ends, the pay-later note, and the "time is free again" note.
 * Wording: booking_hold.* in the translation files (copy-<language>.json).
 */
import type { StudioWords } from "./email-dist/config/studio-words.js";
import { localeFor } from "./email-dist/format.js";
import { STUDIO_TIME_ZONE } from "./email-dist/studioTime.js";
import { directionOf, type Language } from "./email-dist/i18n/languages.js";
import { copyIn } from "./email-dist/i18n/copy.js";

function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

type HoldEmail = "reminder" | "pay_later" | "released";

/**
 * "Hello Dana," and the email's own line, then the button. Every hold email may
 * reach someone who already paid, or by mistake (owner, 22 Dec 2026).
 */
function holdEmail(
  kind: HoldEmail,
  lang: Language,
  schoolName: string,
  name: string | null | undefined,
  startsAt: string,
  url: string,
): string {
  const t = copyIn(lang);
  const first = (name ?? "").trim().split(/\s+/)[0] ?? "";
  const greeting = first ? t("booking_hold.greeting_named", { name: escapeHtml(first) }) : t("booking_hold.greeting");
  const when = escapeHtml(new Date(startsAt).toLocaleString(localeFor(lang), { timeZone: STUDIO_TIME_ZONE }));
  return `<div dir="${directionOf(lang)}"><h2>${escapeHtml(schoolName)}</h2><p>${greeting}</p><p>${t(`booking_hold.${kind}_body`, { when })}</p>` +
    `<p><a href="${escapeHtml(url)}">${t(`booking_hold.${kind}_button`)}</a></p>` +
    `<p style="color:#6b7280;font-size:14px">${t("booking_hold.mistake")}</p></div>`;
}

export function reminderHtml(lang: Language, schoolName: string, name: string | null | undefined, startsAt: string, bookUrl: string): string {
  return holdEmail("reminder", lang, schoolName, name, startsAt, bookUrl);
}

export function payLaterHtml(lang: Language, schoolName: string, name: string | null | undefined, startsAt: string, payUrl: string): string {
  return holdEmail("pay_later", lang, schoolName, name, startsAt, payUrl);
}

export function releasedHtml(lang: Language, schoolName: string, name: string | null | undefined, startsAt: string, bookUrl: string): string {
  return holdEmail("released", lang, schoolName, name, startsAt, bookUrl);
}

export function reminderSubject(lang: Language, schoolName: string, studioWords?: StudioWords): string {
  return copyIn(lang, studioWords)("booking_hold.reminder_subject", { studio: schoolName });
}

export function payLaterSubject(lang: Language): string {
  return copyIn(lang)("booking_hold.pay_later_subject");
}

export function releasedSubject(lang: Language, schoolName: string, studioWords?: StudioWords): string {
  return copyIn(lang, studioWords)("booking_hold.released_subject", { studio: schoolName });
}
