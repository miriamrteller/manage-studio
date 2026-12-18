/** The languages OpalSwift writes in (screens and emails). */
export declare const SUPPORTED_LANGUAGES: readonly ["en", "he"];
export type Language = typeof SUPPORTED_LANGUAGES[number];
export declare function isLanguage(value: unknown): value is Language;
/**
 * The language of a language code or locale, such as 'he', 'he-IL' or 'en-GB'.
 * Anything else (empty, unknown, not a string) gets the fallback.
 */
export declare function languageOf(value: unknown, fallback?: Language): Language;
export declare function parseLanguage(value: unknown): Language | null;
export declare function otherLanguage(language: Language): Language;
//# sourceMappingURL=languages.d.ts.map