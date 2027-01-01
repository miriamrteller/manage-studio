import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { LANGUAGES, type Language } from '@shared/i18n/languages';

/** Which language of an email to work on, among `codes`. Nothing to choose: nothing shown. */
export function LanguageButtons({ codes, value, onChange }: { codes: readonly Language[]; value: Language; onChange: (lang: Language) => void }) {
  const { t } = useTranslation();
  if (codes.length < 2) return null;
  return (
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label={t('platform_emails.language')}>
      {LANGUAGES.filter((l) => codes.includes(l.code)).map((l) => (
        <Button key={l.code} type="button" size="sm" variant={l.code === value ? 'default' : 'outline'} aria-pressed={l.code === value} onClick={() => onChange(l.code)}>
          <span lang={l.code}>{l.nativeName}</span>
        </Button>
      ))}
    </div>
  );
}
