import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { useTenant } from '@/hooks/useTenant';
import { useHasFeature } from '@/hooks/useHasFeature';
import { ScheduleService } from '@/features/scheduling/service';
import type { ScheduleEvent } from '@/features/scheduling/types';
import { diaryLink } from '@/features/scheduling/lib/diaryLink';
import { loadRange } from '@/features/scheduling/lib/diaryTime';
import { queryKeys } from '@/lib/queryKeys';
import { FEATURES } from '@shared/index';
import { localeFor } from '@shared/format';
import { STUDIO_TIME_ZONE, addStudioDays, studioDate } from '@shared/studioTime';

/** Today and the next 3 days. */
export const COMING_UP_DAYS = 4;
const DIARY_PATH = '/admin/bookings/diary';

/** Pure: the events of each day from `today`, in time order; days with nothing are left out. */
export function eventsByDay(events: ScheduleEvent[], today: string, days = COMING_UP_DAYS) {
  const wanted = Array.from({ length: days }, (_, i) => addStudioDays(today, i));
  return wanted
    .map((day) => ({
      day,
      events: events
        .filter((event) => studioDate(new Date(event.starts_at)) === day)
        .sort((a, b) => a.starts_at.localeCompare(b.starts_at)),
    }))
    .filter((entry) => entry.events.length > 0);
}

/**
 * Home: today and the next 3 days (easy-to-find audit, 24 Dec 2026), from the same events as
 * the Diary, so nothing is copied. Classes, sessions, bookings and blocked time.
 */
export function ComingUp() {
  const { t, i18n } = useTranslation();
  const tenant = useTenant();
  const { hasAnyFeature } = useHasFeature();
  const hasDiary = hasAnyFeature([FEATURES.billing.quotes, FEATURES.scheduling.clientBooking]);
  const today = studioDate();
  const range = useMemo(() => loadRange(today, addStudioDays(today, COMING_UP_DAYS - 1)), [today]);
  const { data: events = [], isLoading } = useQuery({
    queryKey: queryKeys.diaryEvents(tenant?.id, 'home', today),
    enabled: Boolean(tenant?.id),
    queryFn: () => ScheduleService.listEvents(tenant!, range),
  });
  if (isLoading) return null;
  const locale = localeFor(i18n.language);
  const dayName = (day: string) =>
    day === today
      ? t('home.coming_up.today')
      : new Intl.DateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'short', timeZone: 'UTC' }).format(
          new Date(`${day}T12:00:00Z`),
        );
  const time = (iso: string) =>
    new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: STUDIO_TIME_ZONE }).format(
      new Date(iso),
    );
  const byDay = eventsByDay(events, today);
  return (
    <section className="space-y-2" aria-labelledby="coming-up-title">
      <h2 id="coming-up-title" className="text-xl font-semibold">{t('home.coming_up.title')}</h2>
      {byDay.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('home.coming_up.nothing')}</p>
      ) : (
        <ul className="divide-y rounded-lg border bg-white">
          {byDay.map(({ day, events: list }) => (
            <li key={day} className="px-4 py-2">
              <p className="text-sm font-semibold">{dayName(day)}</p>
              <ul className="text-sm">
                {list.map((event) => (
                  <li key={event.id} className="flex gap-3">
                    <span className="tabular-nums text-muted-foreground">
                      {event.event_type === 'blocked' ? t('home.coming_up.blocked') : time(event.starts_at)}
                    </span>
                    {hasDiary && event.event_type !== 'blocked' ? (
                      <Link to={diaryLink(event)} className="inline-flex min-h-6 items-center underline underline-offset-2">{event.title}</Link>
                    ) : (
                      <span>{event.title}</span>
                    )}
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      )}
      {hasDiary && (
        <Link to={DIARY_PATH} className="text-sm font-medium underline">
          {t('home.coming_up.open_diary')}
        </Link>
      )}
    </section>
  );
}
