import { applyPaymentReminderShell, PAYMENT_REMINDER_SHELLS } from "./payment-email-shells/generated.ts";
import { applyEmailBrand } from "./email-brand.ts";
import { languageOf, type Language } from "./email-dist/i18n/languages.js";
import { copy } from "./email-dist/i18n/copy.js";
import { EMAIL_TEMPLATE_NAMES, getEmailStrings } from "./email-dist/i18n/email-wording.js";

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
   * Pay-at-the-studio tenant: the pay button and link are replaced by the studio's
   * own instructions (tenants.offline_payment_instructions).
   */
  offline?: { instructions: string | null };
}

/** The "Make Payment" button block and the plain-text link box of the generated shell. */
// The primary button (EmailPrimaryButton): a gradient table with a solid bgcolor fallback.
const PAY_BUTTON_BLOCK = /<table role="presentation"[^>]*style="margin:0 auto 28px;border-collapse:separate">[\s\S]*?<\/table>/;
const PAY_LINK_BOX = /<div style="background-color:#f3f4f6;padding:12px;border-radius:4px;margin-bottom:25px;word-break:break-all"><a [\s\S]*?<\/a><\/div>/;
/** The generated shell's own wording, which the rest of this file finds and replaces. */
function shellWording(lang: Language): { intro: string; loginHint: string; cta: string } {
  const strings = getEmailStrings(lang, EMAIL_TEMPLATE_NAMES.PAYMENT_REMINDER);
  return { intro: String(strings.intro), loginHint: String(strings.payment_details), cta: String(strings.cta_button) };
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

/** Escaped, line breaks kept, so a studio can list bank details on separate lines. */
export function renderOfflineInstructionsBlock(
  lang: Language,
  instructions: string | null,
  accentColor: string,
): string {
  const text = instructions?.trim() ? instructions.trim() : copy(lang, "payment_reminder.offline_fallback");
  const body = escapeHtml(text).replace(/\r?\n/g, "<br/>");
  return (
    `<div style="background-color:#f0f9ff;padding:20px;border-radius:8px;margin-bottom:25px;` +
    `border-inline-start:4px solid ${escapeHtml(accentColor)}">` +
    `<p style="font-size:14px;line-height:24px;margin:0 0 10px 0;font-weight:600">${copy(lang, "payment_reminder.offline_heading")}</p>` +
    `<p style="font-size:14px;line-height:1.6;margin:0">${body}</p></div>`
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

  if (input.intro) {
    html = html.replace(introPattern(wording.intro), input.intro);
  }

  if (input.offline) {
    return html
      .replace(PAY_BUTTON_BLOCK, renderOfflineInstructionsBlock(lang, input.offline.instructions, input.accentColor))
      .replace(PAY_LINK_BOX, "")
      .replace(new RegExp(`<p[^>]*>${escapeRegExp(wording.loginHint)}</p>`), "");
  }

  if (input.ctaButton) {
    html = html.split(`>${wording.cta}<`).join(`>${input.ctaButton}<`);
  }

  return html;
}
