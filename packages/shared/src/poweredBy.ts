/**
 * "Powered by OpalSwift": the small line with OpalSwift's logo and a link to opalswift.com
 * that every email and every document OpalSwift makes carries (owner, 23 Dec 2026).
 *
 * The one home of the link, the logo and the email/PDF line. The wording lives in the
 * email wording files (base.footer.powered_by / powered_by_logo_alt) and, for screens, in
 * apps/web/src/i18n (common.powered_by).
 *
 * Emails get it once, at send time, in sendHtmlEmail (supabase/functions/_shared/email-client.ts),
 * so a new email can't miss it and the email shells stay as they are. Documents: the contract
 * PDF footer (contract-pdf/render.ts) and the studio pages' footer (AppLayout). A guard test
 * (apps/web/src/__tests__/powered-by-guard.test.ts) keeps it that way.
 */
import { wordingFor } from './i18n/email-wording.js';
import { LANGUAGES, LIVE_LANGUAGES, parseLanguage, type Language } from './i18n/languages.js';

/** OpalSwift's marketing site. */
export const OPALSWIFT_SITE_URL = 'https://opalswift.com';

/** The site's questions and answers. */
export const OPALSWIFT_FAQ_URL = `${OPALSWIFT_SITE_URL}/#faq`;

/** OpalSwift's contact address, known to arrive (23 Dec 2026; support@ has no mail route yet). */
export const OPALSWIFT_CONTACT_EMAIL = 'hello@opalswift.com';

/**
 * The OpalSwift gem, 64px, as served by opalswift.com (apps/marketing/public/favicon-64.png).
 * Emails show it at 16px; 64px keeps it sharp on high-density screens.
 */
export const OPALSWIFT_LOGO_URL = `${OPALSWIFT_SITE_URL}/favicon-64.png`;

/** Marks the email line so it is added once only. */
export const POWERED_BY_EMAIL_MARK = '<!--opalswift-powered-by-->';

/**
 * Mid grey that reads on white (4.8:1) and stays readable when an email app turns the
 * message dark. Quiet on purpose: it sits under the studio's own branding.
 */
const QUIET_GREY = '#6b7280';

export interface PoweredByWords {
  text: string;
  logoAlt: string;
}

export function poweredByWords(language: Language): PoweredByWords {
  const footer = (wordingFor(language, (wording) => wording.templates.base)?.footer ?? {}) as Record<string, unknown>;
  return {
    text: typeof footer.powered_by === 'string' ? footer.powered_by : 'Powered by OpalSwift',
    logoAlt: typeof footer.powered_by_logo_alt === 'string' ? footer.powered_by_logo_alt : 'OpalSwift logo',
  };
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/**
 * The email's language, read from its own markup: `<html lang="…">` first, then `dir="rtl"`
 * (the live right-to-left language), else the first live language.
 */
export function emailLanguageOf(html: string): Language {
  const htmlTag = html.match(/<html\b[^>]*>/i)?.[0] ?? '';
  const lang = htmlTag.match(/\blang\s*=\s*["']?([a-zA-Z-]+)/)?.[1];
  const parsed = lang ? parseLanguage(lang.toLowerCase().split('-')[0]) : null;
  if (parsed) return parsed;
  const firstDir = (htmlTag || html.slice(0, 2000)).match(/\bdir\s*=\s*["']?(rtl|ltr)\b/i)?.[1]?.toLowerCase();
  if (firstDir === 'rtl') {
    const rtl = LANGUAGES.find((info) => info.direction === 'rtl' && info.live);
    if (rtl) return rtl.code;
  }
  return LIVE_LANGUAGES[0];
}

/**
 * The email line: a centred, small grey link with the 16px gem. A table, so every email app
 * (Outlook included) keeps it centred; the words are real text, so an app that blocks
 * pictures still shows "Powered by OpalSwift" and the logo's alt text.
 */
export function poweredByEmailHtml(language: Language): string {
  const words = poweredByWords(language);
  const info = LANGUAGES.find((entry) => entry.code === language);
  const dir = info?.direction ?? 'ltr';
  const font = 'font-family:Arial,Helvetica,sans-serif;font-size:12px;line-height:16px;';
  return (
    POWERED_BY_EMAIL_MARK +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" dir="${dir}" style="border-collapse:collapse;margin:0;">` +
    `<tr><td align="center" style="padding:16px 12px 24px;${font}color:${QUIET_GREY};mso-line-height-rule:exactly;">` +
    `<a href="${OPALSWIFT_SITE_URL}" target="_blank" rel="noopener" style="${font}color:${QUIET_GREY};text-decoration:none;">` +
    `<img src="${OPALSWIFT_LOGO_URL}" width="16" height="16" alt="${escapeHtml(words.logoAlt)}" style="display:inline-block;width:16px;height:16px;border:0;outline:none;vertical-align:middle;" />` +
    `&nbsp;<span style="vertical-align:middle;color:${QUIET_GREY};">${escapeHtml(words.text)}</span>` +
    `</a></td></tr></table>`
  );
}

/** The plain-text part's line. */
export function poweredByEmailText(language: Language): string {
  return `${poweredByWords(language).text}: ${OPALSWIFT_SITE_URL}`;
}

/** Whether an email already carries the line. */
export function hasPoweredBy(html: string): boolean {
  return html.includes(POWERED_BY_EMAIL_MARK);
}

/**
 * Adds the line at the very end of the email, under the studio's own footer (just before
 * `</body>`, or at the end when there is no body tag). Adds it once only.
 */
export function withPoweredByHtml(html: string, language: Language = emailLanguageOf(html)): string {
  if (hasPoweredBy(html)) return html;
  const line = poweredByEmailHtml(language);
  const bodyEnd = html.search(/<\/body\s*>/i);
  if (bodyEnd === -1) return html + line;
  return html.slice(0, bodyEnd) + line + html.slice(bodyEnd);
}

/** Adds the line to the plain-text part, once. */
export function withPoweredByText(text: string, language: Language): string {
  const line = poweredByEmailText(language);
  if (text.includes(line)) return text;
  return `${text.trimEnd()}\n\n--\n${line}`;
}
