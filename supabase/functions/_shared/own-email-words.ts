/**
 * The studio's own words in a pre-rendered email shell (owner, 17 Dec 2026: "all emails need to be
 * editable on send"). Used by the payment reminder and sign-your-form shells, which both open with
 * "Hello <name>," and then one intro paragraph in the same style.
 *
 * - message: replaces that intro paragraph ("replace"), or goes just before it ("before") when the
 *   intro says something the client must know (e.g. the card is saved and charged each month).
 * - locked: a line OpalSwift fills in (e.g. "Noa — Kita 3-5") shown in bold under the studio's
 *   message, so the names and class the intro carried are never lost.
 * - signoff: goes at the end of the main content (before the "Thank you," sign-off when there is one).
 * Everything else in the email (names, class, amount, dates, buttons, links) stays as it is.
 * The words are plain text: escaped, blank lines start a new paragraph.
 */

/** The intro paragraph style shared by the generated shells. */
import { ownWordsFor, type EmailTextKey } from "./email-dist/emailTexts.js";
import type { Language } from "./email-dist/i18n/languages.js";
const INTRO_STYLE = "font-size:16px;line-height:1.6;margin-bottom:20px;margin-top:16px";
const INTRO_P = new RegExp(`<p style="${INTRO_STYLE.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}">[\\s\\S]*?</p>`);

function esc(v: string): string {
  return v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

/** Plain text as paragraphs in the shell's intro style. */
export function ownWordsParagraphs(text: string): string {
  return text
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => `<p style="${INTRO_STYLE}">${p.split("\n").map(esc).join("<br/>")}</p>`)
    .join("");
}

const CONTENT_END = "</td></tr></tbody></table></td></tr></tbody></table><hr";
// The payment reminder's sign-off line (payment_reminder.sign_off: "Thank you," / "תודה,").
const BEST_REGARDS = /<p[^>]*>(?:Thank you,|תודה,)<br\/>/;

export function applyOwnWordsToShell(
  html: string,
  words: { message?: string | null; signoff?: string | null; locked?: string | null },
  mode: "replace" | "before" = "replace",
): string {
  let out = html;
  const message = words.message?.trim();
  if (message) {
    const locked = words.locked?.trim();
    const block =
      ownWordsParagraphs(message) +
      (mode === "replace" && locked ? `<p style="${INTRO_STYLE}"><strong>${esc(locked)}</strong></p>` : "");
    out = out.replace(INTRO_P, (intro) => (mode === "before" ? block + intro : block));
  }
  const signoff = words.signoff?.trim();
  if (signoff) {
    const block = ownWordsParagraphs(signoff);
    const regards = out.search(BEST_REGARDS);
    const end = regards >= 0 ? regards : out.indexOf(CONTENT_END);
    if (end >= 0) out = out.slice(0, end) + block + out.slice(end);
  }
  return out;
}

/** The "Hi <name>," / "שלום <name>," paragraph that opens most shells. */
const GREETING_P = /<p[^>]*>(?:Hi|Hello|Dear|שלום|היי)[^<]*,<\/p>/;
/** A quieter closing paragraph ("Questions? Just reply ...") that the sign-off goes above. */
const NEUTRAL_P = /<p style="font-size:14px;line-height:1\.5;color:var\(--email-neutral\)[^"]*">/;

/** Plain text as paragraphs with a given style attribute value. */
function paragraphsStyled(text: string, style: string): string {
  return text
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => `<p style="${style}">${p.split("\n").map(esc).join("<br/>")}</p>`)
    .join("");
}

/**
 * For shells whose intro paragraph has its own style (the photographer emails): the paragraph
 * straight after the greeting is replaced by the studio's message, in the same style. Only a
 * paragraph of plain text is replaced, so nothing filled in by OpalSwift can be lost. The
 * sign-off goes above "Questions? Just reply ..." or at the end of the content.
 */
export function applyOwnWordsAfterGreeting(
  html: string,
  words: { message?: string | null; signoff?: string | null },
): string {
  let out = html;
  const message = words.message?.trim();
  const greeting = GREETING_P.exec(out);
  if (message && greeting) {
    const start = greeting.index + greeting[0].length;
    const intro = /^<p style="([^"]*)">([^<]*)<\/p>/.exec(out.slice(start));
    if (intro) {
      out = out.slice(0, start) + paragraphsStyled(message, intro[1]) + out.slice(start + intro[0].length);
    }
  }
  const signoff = words.signoff?.trim();
  if (signoff) {
    const style = greeting ? (/style="([^"]*)"/.exec(greeting[0])?.[1] ?? INTRO_STYLE) : INTRO_STYLE;
    const neutral = out.search(NEUTRAL_P);
    const end = neutral >= 0 ? neutral : out.indexOf(CONTENT_END);
    if (end >= 0) out = out.slice(0, end) + paragraphsStyled(signoff, style) + out.slice(end);
  }
  return out;
}

/**
 * ownMessage / ownSignoff variables for an automatic email (email-send.ts), only when the studio
 * saved words for it (Edit words, owner 23 Dec 2026). Nothing saved: our wording stays.
 */
export function ownWordsVariables(
  emailTexts: unknown,
  key: EmailTextKey,
  language: Language,
): { ownMessage?: string; ownSignoff?: string } {
  const own = ownWordsFor(emailTexts, key, language);
  return {
    ...(own.message ? { ownMessage: own.message } : {}),
    ...(own.signoff ? { ownSignoff: own.signoff } : {}),
  };
}
