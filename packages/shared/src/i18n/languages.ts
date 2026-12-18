/** The languages OpalSwift writes in (screens and emails). */
export const SUPPORTED_LANGUAGES = ['en', 'he'] as const;
export type Language = typeof SUPPORTED_LANGUAGES[number];

export function isLanguage(value: unknown): value is Language {
  return typeof value === 'string' && (SUPPORTED_LANGUAGES as readonly string[]).includes(value);
}

/**
 * The language of a language code or locale, such as 'he', 'he-IL' or 'en-GB'.
 * Anything else (empty, unknown, not a string) gets the fallback.
 */
export function languageOf(value: unknown, fallback: Language = 'en'): Language {
  if (typeof value !== 'string') return fallback;
  const code = value.slice(0, 2).toLowerCase();
  return isLanguage(code) ? code : fallback;
}

export function parseLanguage(value: unknown): Language | null {
  return isLanguage(value) ? value : null;
}

export function otherLanguage(language: Language): Language {
  return language === 'he' ? 'en' : 'he';
}
