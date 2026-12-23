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
export function defineLanguages<const L extends readonly LanguageInfo[]>(list: L) {
  type Code = L[number]['code'];
  const byCode = new Map<string, LanguageInfo>(list.map((info) => [info.code, info]));
  const codes = list.map((info) => info.code) as Code[];

  function isLanguage(value: unknown): value is Code {
    return typeof value === 'string' && byCode.has(value);
  }

  function parseLanguage(value: unknown): Code | null {
    return isLanguage(value) ? value : null;
  }

  /**
   * The language of a language code or locale, such as 'he', 'he-IL' or 'en_GB'.
   * Anything else (empty, unknown, not a string) gets the fallback.
   */
  function languageOf(value: unknown, fallback: Code = 'en' as Code): Code {
    if (typeof value !== 'string') return fallback;
    const code = value.trim().split(/[-_]/)[0].toLowerCase();
    return isLanguage(code) ? code : fallback;
  }

  /** A language's details. A locale ("he-IL") gives its language; anything unknown gives the first language. */
  function infoOf(language: string): LanguageInfo {
    return byCode.get(language) ?? byCode.get(languageOf(language, codes[0]))!;
  }

  /** Which way a language's text runs. Use this, never "is it Hebrew". */
  function directionOf(language: string): TextDirection {
    return infoOf(language).direction;
  }

  function isRightToLeft(language: string): boolean {
    return directionOf(language) === 'rtl';
  }

  /** The Intl locale for a language, or a locale already ("he-IL", "en-GB"). Unknown gives the fallback's. */
  function localeOf(languageOrLocale: string | null | undefined, fallback: Code = codes[0]): string {
    return infoOf(languageOf(languageOrLocale, fallback)).locale;
  }

  /** The languages to try, in order, for a key with no wording in this language (itself first). */
  function fallbackChain(language: Code): Code[] {
    const chain: Code[] = [];
    for (let next: string | null = language; next && !chain.includes(next as Code); next = infoOf(next).fallback) {
      chain.push(next as Code);
    }
    return chain;
  }

  /**
   * The plural forms a language's wording needs for counted text ("1 class", "2 classes"), such
   * as one/other for English, one/two/other for Hebrew, one/few/many/other for Russian. The
   * wording files hold a key ending _one, _few, ... for each (the i18next plural keys).
   */
  function pluralFormsOf(language: Code): Intl.LDMLPluralRule[] {
    return new Intl.PluralRules(infoOf(language).locale).resolvedOptions().pluralCategories;
  }

  /** The languages studios and clients can pick. */
  const liveLanguages = list.filter((info) => info.live).map((info) => info.code) as Code[];

  /** A language studios and clients can pick, from a link or a saved choice; anything else is null. */
  function parseLiveLanguage(value: unknown): Code | null {
    return isLanguage(value) && (liveLanguages as string[]).includes(value) ? value : null;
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
] as const satisfies readonly LanguageInfo[];

const languages = defineLanguages(LANGUAGES);

export type Language = (typeof LANGUAGES)[number]['code'];

/** Every language code, live or not. The wording files and email texts must cover each one. */
export const SUPPORTED_LANGUAGES: readonly Language[] = languages.codes;
/** The languages studios and clients can pick. */
export const LIVE_LANGUAGES: readonly Language[] = languages.liveLanguages;

export const {
  infoOf: languageInfo,
  isLanguage,
  parseLanguage,
  parseLiveLanguage,
  languageOf,
  directionOf,
  isRightToLeft,
  localeOf,
  fallbackChain,
  pluralFormsOf,
} = languages;

/**
 * The other language of a Hebrew/English pair, for screens that show studio-written text in
 * both. Assumes two languages: don't use it in new code (two-languages guard test).
 */
export function otherLanguage(language: Language): Language {
  return language === 'he' ? 'en' : 'he';
}

/**
 * Text a studio wrote in more than one language ({ en, he }), in the reader's language. When
 * that language is empty: its fallback languages, then any other language with text, so a
 * studio that wrote only one language is still shown. Use it for every studio-written text.
 */
export function pickText(
  byLanguage: Partial<Record<Language, string | null | undefined>>,
  language: Language,
): string {
  const order = [...fallbackChain(language), ...SUPPORTED_LANGUAGES];
  for (const code of order) {
    const text = byLanguage[code];
    if (text) return text;
  }
  return '';
}
