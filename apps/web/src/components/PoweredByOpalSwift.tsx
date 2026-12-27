import { useTranslation } from 'react-i18next';
import { OPALSWIFT_SITE_URL } from '@/lib/opalswiftSite';
import opalswiftGem from '@/assets/opalswift-gem.png';

/**
 * "Powered by OpalSwift": the small, quiet line with the gem and a link to opalswift.com
 * that every document and email carries (owner, 23 Dec 2026). Emails and PDFs draw it from
 * packages/shared/src/poweredBy.ts; this is the same line for pages.
 */
export function PoweredByOpalSwift({ className = '' }: { className?: string }) {
  const { t } = useTranslation();
  return (
    <p className={`text-xs ${className}`}>
      <a
        href={OPALSWIFT_SITE_URL}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex items-center gap-1.5 underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2"
      >
        <img src={opalswiftGem} alt={t('common.powered_by_logo_alt')} width={16} height={16} className="h-4 w-4" />
        <span>{t('common.powered_by')}</span>
        <span className="sr-only"> {t('common.powered_by_new_tab')}</span>
      </a>
    </p>
  );
}
