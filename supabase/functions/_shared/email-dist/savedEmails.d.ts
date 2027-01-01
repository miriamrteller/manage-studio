import { type Language } from './i18n/languages.js';
/** An email kept in Platform → Emails to studios (platform_saved_emails): OpalSwift's own words, kept as data. */
export type SavedEmailWords = Partial<Record<Language, {
    subject: string;
    html: string;
}>>;
export interface SavedEmailIn {
    lang: Language;
    subject: string;
    html: string;
}
/** The email in this language, or in another it has. */
export declare function savedEmailIn(words: SavedEmailWords, lang: Language): SavedEmailIn | null;
/** The whole page of a saved email, as it is sent and as the owner sees it. */
export declare function savedEmailPage(email: SavedEmailIn): string;
//# sourceMappingURL=savedEmails.d.ts.map