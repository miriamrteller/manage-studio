/* @ts-self-types="./languages.d.ts" */
/**
 * The one list of languages OpalSwift writes in (screens and emails), and every rule about them.
 * Everything else reads from here: never compare with 'he' or list 'en' | 'he' elsewhere.
 * How to add a language: docs/architecture/ADDING-A-LANGUAGE.md.
 */
/** Builds the rules for a list of languages. The real list is below; tests build one with a made-up language. */
export function defineLanguages(list) {
    const byCode = new Map(list.map((info) => [info.code, info]));
    const codes = list.map((info) => info.code);
    function isLanguage(value) {
        return typeof value === 'string' && byCode.has(value);
    }
    function parseLanguage(value) {
        return isLanguage(value) ? value : null;
    }
    /**
     * The language of a language code or locale, such as 'he', 'he-IL' or 'en_GB'.
     * Anything else (empty, unknown, not a string) gets the fallback.
     */
    function languageOf(value, fallback = 'en') {
        if (typeof value !== 'string')
            return fallback;
        const code = value.trim().split(/[-_]/)[0].toLowerCase();
        return isLanguage(code) ? code : fallback;
    }
    /** A language's details. A locale ("he-IL") gives its language; anything unknown gives the first language. */
    function infoOf(language) {
        return byCode.get(language) ?? byCode.get(languageOf(language, codes[0]));
    }
    /** Which way a language's text runs. Use this, never "is it Hebrew". */
    function directionOf(language) {
        return infoOf(language).direction;
    }
    function isRightToLeft(language) {
        return directionOf(language) === 'rtl';
    }
    /** The Intl locale for a language, or a locale already ("he-IL", "en-GB"). Unknown gives the fallback's. */
    function localeOf(languageOrLocale, fallback = codes[0]) {
        return infoOf(languageOf(languageOrLocale, fallback)).locale;
    }
    /** The languages to try, in order, for a key with no wording in this language (itself first). */
    function fallbackChain(language) {
        const chain = [];
        for (let next = language; next && !chain.includes(next); next = infoOf(next).fallback) {
            chain.push(next);
        }
        return chain;
    }
    /**
     * The plural forms a language's wording needs for counted text ("1 class", "2 classes"), such
     * as one/other for English, one/two/other for Hebrew, one/few/many/other for Russian. The
     * wording files hold a key ending _one, _few, ... for each (the i18next plural keys).
     */
    function pluralFormsOf(language) {
        return new Intl.PluralRules(infoOf(language).locale).resolvedOptions().pluralCategories;
    }
    /** The languages studios and clients can pick. */
    const liveLanguages = list.filter((info) => info.live).map((info) => info.code);
    /** A language studios and clients can pick, from a link or a saved choice; anything else is null. */
    function parseLiveLanguage(value) {
        return isLanguage(value) && liveLanguages.includes(value) ? value : null;
    }
    return {
        list,
        codes,
        liveLanguages,
        infoOf,
        isLanguage,
        parseLanguage,
        parseLiveLanguage,
        languageOf,
        directionOf,
        isRightToLeft,
        localeOf,
        fallbackChain,
        pluralFormsOf,
    };
}
export const LANGUAGES = [
    {
        code: 'en',
        nativeName: 'English',
        englishName: 'English',
        direction: 'ltr',
        locale: 'en-GB',
        fallback: null,
        live: true,
        legalApproved: true,
    },
    {
        code: 'he',
        nativeName: 'עברית',
        englishName: 'Hebrew',
        direction: 'rtl',
        locale: 'he-IL',
        fallback: null,
        live: true,
        legalApproved: true,
    },
];
const languages = defineLanguages(LANGUAGES);
/** Every language code, live or not. The wording files and email texts must cover each one. */
export const SUPPORTED_LANGUAGES = languages.codes;
/** The languages studios and clients can pick. */
export const LIVE_LANGUAGES = languages.liveLanguages;
export const { infoOf: languageInfo, isLanguage, parseLanguage, parseLiveLanguage, languageOf, directionOf, isRightToLeft, localeOf, fallbackChain, pluralFormsOf, } = languages;
/**
 * The other language of a Hebrew/English pair, for screens that show studio-written text in
 * both. Assumes two languages: don't use it in new code (two-languages guard test).
 */
export function otherLanguage(language) {
    return language === 'he' ? 'en' : 'he';
}
/**
 * Text a studio wrote in more than one language ({ en, he }), in the reader's language. When
 * that language is empty: its fallback languages, then any other language with text, so a
 * studio that wrote only one language is still shown. Use it for every studio-written text.
 */
export function pickText(byLanguage, language) {
    const order = [...fallbackChain(language), ...SUPPORTED_LANGUAGES];
    for (const code of order) {
        const text = byLanguage[code];
        if (text)
            return text;
    }
    return '';
}
