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
/** Who an advertisement says it is from: OpalSwift, and how to reach it (HQ's business details). */
export interface SavedEmailSender {
    address?: string | null;
    phone?: string | null;
}
/**
 * A saved email as it goes out (Communications Law §30A): "פרסומת" first in the subject, and who sends
 * it with a stop link under it, in the email's language.
 */
export declare function savedEmailAd(email: SavedEmailIn, sender: SavedEmailSender, stopUrl: string): {
    subject: string;
    html: string;
};
export interface PastedPerson {
    email: string;
    name: string | null;
}
/** A pasted list: one a line, or with commas, as plain addresses or "Name <address>". Each address once. */
export declare function parsePastedPeople(text: string): {
    people: PastedPerson[];
    wrong: string[];
};
//# sourceMappingURL=savedEmails.d.ts.map