import i18n from '@/i18n/i18n';
import { languageOf, type Language } from '@shared/i18n/languages';

/** The app language the reader uses: forms are shown in it when the studio has that version. */
export function readerLanguage(): Language {
  return languageOf(i18n.language);
}
