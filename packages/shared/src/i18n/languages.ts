/** The languages OpalSwift writes in (screens and emails). */
export const SUPPORTED_LANGUAGES = ['en', 'he'] as const;
export type EmailLanguage = typeof SUPPORTED_LANGUAGES[number];
