import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { enquirePath } from '@/lib/enquirePath';
import { localeFor } from '@shared/format';
import { STUDIO_TIME_ZONE } from '@shared/studioTime';

/**
 * A studio with a last bookable day, once nothing is left to book (owner, 29 Dec 2026): it says
 * so plainly and offers the enquiry form, with the package filled in, instead of an empty calendar.
 */
export function NoTimesLeft({ offeringId, lastDay, reason }: { offeringId: string; lastDay: string; reason: 'closed' | 'taken' }) {
  const { t, i18n } = useTranslation();
  const day = new Intl.DateTimeFormat(localeFor(i18n.language), {
    timeZone: STUDIO_TIME_ZONE,
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  }).format(new Date(`${lastDay}T12:00:00Z`));
  return (
    <div className="max-w-xl space-y-2 rounded-lg border border-gray-200 bg-white p-4" role="status" data-testid="no-times-left">
      {reason === 'closed' ? (
        <>
          <h2 className="font-semibold">{t('scheduling.book.closed_title')}</h2>
          <p>{t('scheduling.book.closed_last_day', { day })}</p>
        </>
      ) : (
        <h2 className="font-semibold">{t('scheduling.book.taken_title', { day })}</h2>
      )}
      <p className="text-sm text-gray-600">{t('scheduling.book.no_times_message')}</p>
      <Link
        to={enquirePath(offeringId)}
        className="inline-flex min-h-11 w-full items-center justify-center rounded-md bg-primary px-5 text-sm font-medium text-on-primary hover:bg-primary-hover"
      >
        {t('scheduling.book.send_message')}
      </Link>
    </div>
  );
}
