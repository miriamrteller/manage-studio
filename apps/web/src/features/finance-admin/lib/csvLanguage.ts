import { useState } from 'react';
import type { i18n as I18n, TFunction } from 'i18next';
import { isLanguage, languageOf, type Language } from '@shared/i18n/languages';
import { localStore } from '@/lib/browserStorage';

/** Language of a downloaded CSV: headers, document types, reasons and method names. */

const STORAGE_KEY = 'opalswift.finance.csvLanguage';

export function csvLanguageFromApp(appLanguage: string | undefined): Language {
  return languageOf(appLanguage);
}

/** A translator fixed to the CSV's language, whatever the app is showing (loads it if needed). */
export async function csvT(i18n: Pick<I18n, 'getFixedT' | 'loadLanguages'>, language: Language): Promise<TFunction> {
  await i18n.loadLanguages(language);
  return i18n.getFixedT(language);
}

/**
 * The CSV language, prefilled from the app language and editable. The last choice is
 * remembered in this browser only (a convenience; nothing depends on it).
 */
export function useCsvLanguage(appLanguage: string | undefined) {
  const [language, setLanguageState] = useState<Language>(() => {
    try {
      const saved = localStore.getItem(STORAGE_KEY);
      if (isLanguage(saved)) return saved;
    } catch {
      // Storage unavailable: fall back to the app language.
    }
    return csvLanguageFromApp(appLanguage);
  });
  const setLanguage = (value: Language) => {
    setLanguageState(value);
    try {
      localStore.setItem(STORAGE_KEY, value);
    } catch {
      // Ignore: the choice still applies to this page.
    }
  };
  return { language, setLanguage };
}
