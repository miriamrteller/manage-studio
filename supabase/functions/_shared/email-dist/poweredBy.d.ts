import { type Language } from './i18n/languages.js';
/** OpalSwift's marketing site. */
export declare const OPALSWIFT_SITE_URL = "https://opalswift.com";
/** The site's questions and answers. */
export declare const OPALSWIFT_FAQ_URL = "https://opalswift.com/#faq";
/** OpalSwift's contact address, known to arrive (23 Dec 2026; support@ has no mail route yet). */
export declare const OPALSWIFT_CONTACT_EMAIL = "hello@opalswift.com";
/**
 * The OpalSwift gem, 64px, as served by opalswift.com (apps/marketing/public/favicon-64.png).
 * Emails show it at 16px; 64px keeps it sharp on high-density screens.
 */
export declare const OPALSWIFT_LOGO_URL = "https://opalswift.com/favicon-64.png";
/** Marks the email line so it is added once only. */
export declare const POWERED_BY_EMAIL_MARK = "<!--opalswift-powered-by-->";
export interface PoweredByWords {
    text: string;
    logoAlt: string;
}
export declare function poweredByWords(language: Language): PoweredByWords;
/**
 * The email's language, read from its own markup: `<html lang="…">` first, then `dir="rtl"`
 * (the live right-to-left language), else the first live language.
 */
export declare function emailLanguageOf(html: string): Language;
/**
 * The email line: a centred, small grey link with the 16px gem. A table, so every email app
 * (Outlook included) keeps it centred; the words are real text, so an app that blocks
 * pictures still shows "Powered by OpalSwift" and the logo's alt text.
 */
export declare function poweredByEmailHtml(language: Language): string;
/** The plain-text part's line. */
export declare function poweredByEmailText(language: Language): string;
/** Whether an email already carries the line. */
export declare function hasPoweredBy(html: string): boolean;
/**
 * Adds the line at the very end of the email, under the studio's own footer (just before
 * `</body>`, or at the end when there is no body tag). Adds it once only.
 */
export declare function withPoweredByHtml(html: string, language?: Language): string;
/** Adds the line to the plain-text part, once. */
export declare function withPoweredByText(text: string, language: Language): string;
//# sourceMappingURL=poweredBy.d.ts.map