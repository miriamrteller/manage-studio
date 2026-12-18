/* @ts-self-types="./languages.d.ts" */
/** The languages OpalSwift writes in (screens and emails). */
export const SUPPORTED_LANGUAGES = ['en', 'he'];
export function isLanguage(value) {
    return typeof value === 'string' && SUPPORTED_LANGUAGES.includes(value);
}
/**
 * The language of a language code or locale, such as 'he', 'he-IL' or 'en-GB'.
 * Anything else (empty, unknown, not a string) gets the fallback.
 */
export function languageOf(value, fallback = 'en') {
    if (typeof value !== 'string')
        return fallback;
    const code = value.slice(0, 2).toLowerCase();
    return isLanguage(code) ? code : fallback;
}
export function parseLanguage(value) {
    return isLanguage(value) ? value : null;
}
export function otherLanguage(language) {
    return language === 'he' ? 'en' : 'he';
}
