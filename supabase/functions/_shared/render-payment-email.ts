import { applyPaymentReminderShell, PAYMENT_REMINDER_SHELLS } from "./payment-email-shells/generated.ts";
import { applyEmailBrand } from "./email-brand.ts";
import { languageOf, type Language } from "./email-dist/i18n/languages.js";
import { copy } from "./email-dist/i18n/copy.js";
import { wordingFor } from "./email-dist/i18n/email-wording.js";
import type { PayWayLine } from "./email-dist/payText.js";

export interface RenderPaymentReminderInput {
  language: Language;
  schoolName: string;
  recipientName: string;
  amountFormatted: string;
  className: string;
  dueDate: string;
  paymentUrl: string;
  description: string;
  primaryColor: string;
  accentColor: string;
  intro?: string;
  ctaButton?: string;
  /**
   * Pay-at-the-studio tenant: the pay button and link are replaced by how to pay the
   * studio: its ways to pay, then its own words (studioPayText, packages/shared/src/payText.ts).
   */
  offline?: { instructions: string | null; ways?: PayWayLine[] };
  /**
   * What the email says under the payment, in place of the usual "Already paid? ... ignore this
   * email" and "You can also pay from your account": a month's class fee can't be paid there, and
   * the studio needs to hear it was paid.
   */
  afterText?: string;
}

/** The "Make Payment" button block and the plain-text link box of the generated shell. */
// The primary button (EmailPrimaryButton): a gradient table with a solid bgcolor fallback.
const PAY_BUTTON_BLOCK = /<table role="presentation"[^>]*style="margin:0 auto 28px;border-collapse:separate">[\s\S]*?<\/table>/;
const PAY_LINK_BOX = /<div style="background-color:#f3f4f6;padding:12px;border-radius:4px;margin-bottom:25px;word-break:break-all"><a [\s\S]*?<\/a><\/div>/;
/** The generated shell's own wording, which the rest of this file finds and replaces. */
function shellWording(lang: Language): { intro: string; loginHint: string; cta: string; questions: string } {
  const strings = wordingFor(lang, (wording) => wording.templates.payment_reminder) ?? {};
  return {
    intro: String(strings.intro),
    loginHint: String(strings.payment_details),
    cta: String(strings.cta_button),
    questions: String(strings.questions_text),
  };
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

const escapedLines = (text: string) => escapeHtml(text).replace(/\r?\n/g, "<br/>");

/**
 * How to pay the studio, in place of the Pay button: each way it takes (with its own
 * details), then the studio's own words. Escaped, line breaks kept, so a studio can list
 * bank details on separate lines. Each text appears once (studioPayText removes repeats).
 */
export function renderOfflineInstructionsBlock(
  lang: Language,
  instructions: string | null,
  accentColor: string,
  ways: PayWayLine[] = [],
): string {
  const own = instructions?.trim() || null;
  const p = (html: string, last = false) =>
    `<p style="font-size:14px;line-height:1.6;margin:${last ? "0" : "0 0 8px 0"}">${html}</p>`;
  const heading = (text: string) =>
    `<p style="font-size:14px;line-height:24px;margin:0 0 10px 0;font-weight:600">${text}</p>`;
  let body = "";
  if (ways.length) {
    body += ways
      .map((w, i) =>
        p(
          `<strong>${w.name ? escapeHtml(w.name) : copy(lang, `payment_reminder.way_${w.method}`)}</strong>` +
            (w.text ? `<br/>${escapedLines(w.text)}` : ""),
          i === ways.length - 1 && !own,
        )
      )
      .join("");
    if (own) body += `<div style="margin-top:14px">${heading(copy(lang, "payment_reminder.own_words"))}${p(escapedLines(own), true)}</div>`;
  } else {
    body = p(escapedLines(own ?? copy(lang, "payment_reminder.offline_fallback")), true);
  }
  return (
    `<div style="background-color:#f0f9ff;padding:20px;border-radius:8px;margin-bottom:25px;` +
    `border-inline-start:4px solid ${escapeHtml(accentColor)}">` +
    heading(copy(lang, "payment_reminder.offline_heading")) +
    body +
    `</div>`
  );
}

/** The shell's intro sentence, with any class description: "... for Ballet 1." */
function introPattern(intro: string): RegExp {
  const [before, after = ""] = intro.split("{description}");
  return new RegExp(`${escapeRegExp(before)}[^<]*?${escapeRegExp(after)}(?=<)`);
}

/** Render payment reminder HTML without React (Deno-safe). */
export function renderPaymentReminderHtml(input: RenderPaymentReminderInput): string {
  const lang = languageOf(input.language);
  const shell = PAYMENT_REMINDER_SHELLS[lang];
  const wording = shellWording(lang);
  let html = applyEmailBrand(applyPaymentReminderShell(shell, input), input.primaryColor, input.accentColor);

  const { intro, afterText } = input;
  if (intro) {
    // As a function: a "$" in the text (an amount) must stay a "$".
    html = html.replace(introPattern(wording.intro), () => intro);
  }
  const loginHint = new RegExp(`<p[^>]*>${escapeRegExp(wording.loginHint)}</p>`);
  if (afterText) {
    const questions = escapeHtml(wording.questions).replace(/'/g, "&#x27;");
    html = html.replace(loginHint, "").split(questions).join(escapeHtml(afterText));
  }

  if (input.offline) {
    return html
      .replace(PAY_BUTTON_BLOCK, renderOfflineInstructionsBlock(lang, input.offline.instructions, input.accentColor, input.offline.ways))
      .replace(PAY_LINK_BOX, "")
      .replace(loginHint, "");
  }

  if (input.ctaButton) {
    html = html.split(`>${wording.cta}<`).join(`>${input.ctaButton}<`);
  }

  return html;
}
