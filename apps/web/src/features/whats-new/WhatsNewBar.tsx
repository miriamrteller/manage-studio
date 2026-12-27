import { useTranslation } from 'react-i18next';
import { useLocation } from 'react-router-dom';
import { Alert } from '@/components/ui/alert';
import { languageOf } from '@shared/i18n/languages';
import { studioDate } from '@shared/studioTime';
import { monthName } from './availability';
import { useWhatsNew } from './WhatsNewContext';
import { useIsReleased } from './useEarlyFeatures';
import { CALMER_LOOK_RELEASE } from '@/lib/calmerLook';

/**
 * The small "What's new" bar at the top of admin pages (owner, 24 Dec 2026: replaces the
 * popup). It sits in the page, under the header, so it never covers the menu or a button.
 * "See what's new" opens the full list; × closes it until something newer arrives.
 */
export function WhatsNewBar() {
  const { t, i18n } = useTranslation();
  const { pathname } = useLocation();
  const { newItems, openWhatsNew, dismissNew } = useWhatsNew();
  // The calmer look (owner, 26 Dec 2026): the bar takes the studio's own colours, not a fixed blue.
  const calmerLook = useIsReleased()(CALMER_LOOK_RELEASE);
  if (newItems.length === 0 || !pathname.startsWith('/admin')) return null;

  const month = monthName(studioDate().slice(0, 7), languageOf(i18n.language));
  const needYou = newItems.filter((r) => r.needsAction).length;
  const summary =
    newItems.length === 1
      ? t(`whats_new.items.${newItems[0].id}.title`)
      : t('whats_new.bar.count', { count: newItems.length });

  return (
    <Alert
      variant={calmerLook ? 'default' : 'info'}
      role="region"
      aria-label={t('whats_new.title')}
      className={
        calmerLook
          ? 'whats-new-bar-studio mb-4 !p-3'
          : 'mb-4 !p-3'
      }
      dismissLabel={t('whats_new.bar.close')}
      onDismiss={dismissNew}
    >
      <p className="text-sm">
        <strong className="font-semibold">{t('whats_new.bar.title', { month })}</strong>{' '}
        {summary}
        {needYou > 0 && <> {t('whats_new.bar.need_you', { count: needYou })}</>}{' '}
        <button
          type="button"
          onClick={openWhatsNew}
          className="!min-h-0 touch-target-extend inline font-semibold underline hover:no-underline focus-visible:outline-2 focus-visible:outline-offset-1"
        >
          {t('whats_new.bar.see_all')}
        </button>
      </p>
    </Alert>
  );
}
