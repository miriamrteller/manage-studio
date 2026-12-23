/**
 * The one list of languages OpalSwift writes in (screens and emails), and every rule about them.
 * Everything else reads from here: never compare with 'he' or list 'en' | 'he' elsewhere.
 * How to add a language: docs/architecture/ADDING-A-LANGUAGE.md.
 */
export type TextDirection = 'ltr' | 'rtl';
export interface LanguageInfo {
    /** The language code (ISO 639-1), as stored in the database and sent in links (?lang=). */
    readonly code: string;
    /** The language's name in itself, as a picker shows it ("עברית", "English"). */
    readonly nativeName: string;
    /** The language's name in English, for docs and logs. */
    readonly englishName: string;
    /** Which way its text runs. */
    readonly direction: TextDirection;
    /** The Intl locale for dates, times, numbers and money. */
    readonly locale: string;
    /**
     * The language whose wording shows when a key has no wording in this one, or null for none.
     * English and Hebrew hold every key (i18n-parity test), so they have none; a new language
     * falls back to English while its translation is being checked.
     */
    readonly fallback: string | null;
    /** Shown to studios and clients. Off while a language is being built and checked. */
    readonly live: boolean;
    /**
     * Legal documents (terms, privacy, DPA, waivers) exist in this language and a lawyer approved
     * them. Without it, legal documents show in the studio's own language (Hebrew or English).
     */
    readonly legalApproved: boolean;
}
/** Builds the rules for a list of languages. The real list is below; tests build one with a made-up language. */
export declare function defineLanguages<const L extends readonly LanguageInfo[]>(list: L): {
    list: L;
    codes: L[number]["code"][];
    liveLanguages: L[number]["code"][];
    infoOf: (language: string) => LanguageInfo;
    isLanguage: (value: unknown) => value is L[number]["code"];
    parseLanguage: (value: unknown) => L[number]["code"] | null;
    parseLiveLanguage: (value: unknown) => L[number]["code"] | null;
    languageOf: (value: unknown, fallback?: L[number]["code"]) => L[number]["code"];
    directionOf: (language: string) => TextDirection;
    isRightToLeft: (language: string) => boolean;
    localeOf: (languageOrLocale: string | null | undefined, fallback?: L[number]["code"]) => string;
    fallbackChain: (language: L[number]["code"]) => L[number]["code"][];
    pluralFormsOf: (language: L[number]["code"]) => Intl.LDMLPluralRule[];
};
export declare const LANGUAGES: readonly [{
    readonly code: "en";
    readonly nativeName: "English";
    readonly englishName: "English";
    readonly direction: "ltr";
    readonly locale: "en-GB";
    readonly fallback: null;
    readonly live: true;
    readonly legalApproved: true;
}, {
    readonly code: "he";
    readonly nativeName: "עברית";
    readonly englishName: "Hebrew";
    readonly direction: "rtl";
    readonly locale: "he-IL";
    readonly fallback: null;
    readonly live: true;
    readonly legalApproved: true;
}];
export type Language = (typeof LANGUAGES)[number]['code'];
/** Every language code, live or not. The wording files and email texts must cover each one. */
export declare const SUPPORTED_LANGUAGES: readonly Language[];
/** The languages studios and clients can pick. */
export declare const LIVE_LANGUAGES: readonly Language[];
export declare const languageInfo: (language: string) => LanguageInfo, isLanguage: (value: unknown) => value is "en" | "he", parseLanguage: (value: unknown) => "en" | "he" | null, parseLiveLanguage: (value: unknown) => "en" | "he" | null, languageOf: (value: unknown, fallback?: "en" | "he") => "en" | "he", directionOf: (language: string) => TextDirection, isRightToLeft: (language: string) => boolean, localeOf: (languageOrLocale: string | null | undefined, fallback?: "en" | "he") => string, fallbackChain: (language: "en" | "he") => ("en" | "he")[], pluralFormsOf: (language: "en" | "he") => Intl.LDMLPluralRule[];
/**
 * The other language of a Hebrew/English pair, for screens that show studio-written text in
 * both. Assumes two languages: don't use it in new code (two-languages guard test).
 */
export declare function otherLanguage(language: Language): Language;
/**
 * Text a studio wrote in more than one language ({ en, he }), in the reader's language. When
 * that language is empty: its fallback languages, then any other language with text, so a
 * studio that wrote only one language is still shown. Use it for every studio-written text.
 */
export declare function pickText(byLanguage: Partial<Record<Language, string | null | undefined>>, language: Language): string;
//# sourceMappingURL=languages.d.ts.map