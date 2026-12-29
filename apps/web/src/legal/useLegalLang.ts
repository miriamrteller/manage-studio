import { useTranslation } from 'react-i18next';
import type { Language } from '@shared/i18n/languages';

export function useLegalLang(): Language {
  const { i18n } = useTranslation();
  return (i18n.language ?? 'he').startsWith('en') ? 'en' : 'he';
}
