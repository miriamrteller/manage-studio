/**
 * The studio's own words in a pre-rendered email shell (owner, 17 Dec 2026: "all emails need to be
 * editable on send"). Used by the payment reminder and sign-your-form shells, which both open with
 * "Hello <name>," and then one intro paragraph in the same style.
 *
 * - message: replaces that intro paragraph ("replace"), or goes just before it ("before") when the
 *   intro says something the client must know (e.g. the card is saved and charged each month).
 * - locked: a line OpalSwift fills in (e.g. "Noa — Kita 3-5") shown in bold under the studio's
 *   message, so the names and class the intro carried are never lost.
 * - signoff: goes at the end of the main content (before "Best regards" when there is one).
 * Everything else in the email (names, class, amount, dates, buttons, links) stays as it is.
 * The words are plain text: escaped, blank lines start a new paragraph.
 */

/** The intro paragraph style shared by the generated shells. */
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
const BEST_REGARDS = /<p[^>]*>Best regards,<br\/>/;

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
