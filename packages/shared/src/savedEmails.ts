import { emailPageShell } from './leadShare.js';
import { type Language, SUPPORTED_LANGUAGES } from './i18n/languages.js';

/** An email kept in Platform → Emails to studios (platform_saved_emails): OpalSwift's own words, kept as data. */
export type SavedEmailWords = Partial<Record<Language, { subject: string; html: string }>>;
export interface SavedEmailIn {
  lang: Language;
  subject: string;
  html: string;
}

/** The email in this language, or in another it has. */
export function savedEmailIn(words: SavedEmailWords, lang: Language): SavedEmailIn | null {
  for (const l of [lang, ...SUPPORTED_LANGUAGES]) {
    const found = words[l];
    if (found) return { lang: l, ...found };
  }
  return null;
}

/** The whole page of a saved email, as it is sent and as the owner sees it. */
export function savedEmailPage(email: SavedEmailIn): string {
  return emailPageShell(email.lang, email.html);
}
