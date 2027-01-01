import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/utils';
import { localeFor } from '@shared/format';
import { STUDIO_TIME_ZONE, addStudioDays, studioDate } from '@shared/studioTime';
import { useAvailableSlots, type MovingBooking } from '../hooks/useAvailableSlots';
import { NEXT_SLOT_SEARCH_DAYS, useNextAvailableSlot } from '../hooks/useNextAvailableSlot';
import type { AvailableSlot } from '../bookingService';
import { NoTimesLeft } from './NoTimesLeft';
import { ScrollBox } from '@/components/ui/scroll-box';

/** Days shown at once: two weeks, fetched in one call. */
export const SLOT_PICKER_DAYS = 14;

export interface SlotPickerProps {
  subdomain: string;
  offeringId: string;
  selectedSlot: AvailableSlot | null;
  onSelectSlot: (slot: AvailableSlot) => void;
  /** The studio's first and last bookable day: the days start and stop there. */
  firstDay?: string | null;
  lastDay?: string | null;
  /** Moving a booking: the times it can move to, as if it weren't there. */
  moving?: MovingBooking | null;
}

const timeFormat = new Intl.DateTimeFormat('en-GB', {
  timeZone: STUDIO_TIME_ZONE,
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

/** A day as noon UTC, so formatting it in Israel time never slips to the day before or after. */
function noonOf(isoDate: string): Date {
  return new Date(`${isoDate}T12:00:00Z`);
}

/**
 * Pick a day, then a time (owner, 21 Dec 2026: "Diary and bookings" plan, phase 1). A strip of
 * the next two weeks shows how many times are free each day, and big time buttons show that
 * day's times. One call per two weeks, no calendar library. With nothing free in these two
 * weeks, it offers the first free time further on. Times are Israel time; works right to left.
 */
export function SlotPicker({ subdomain, offeringId, selectedSlot, onSelectSlot, firstDay, lastDay, moving }: SlotPickerProps) {
  const { t, i18n } = useTranslation();
  const locale = localeFor(i18n.language);
  const now = studioDate();
  // Nothing before the first bookable day: the days begin there.
  const today = firstDay && firstDay > now ? firstDay : now;
  // The two weeks shown and the day picked belong to the service they were picked for, so a
  // new service starts again from today. Worked out here, not reset from an effect: an effect
  // runs after the screen is drawn and would wipe a day tapped in between.
  const [view, setView] = useState<{ offeringId: string; windowStart: string; day: string | null }>({
    offeringId,
    windowStart: today,
    day: null,
  });
  const current = view.offeringId === offeringId ? view : { offeringId, windowStart: today, day: null };
  const { windowStart, day } = current;
  const setWindowStart = (next: string) => setView((v) => ({ ...(v.offeringId === offeringId ? v : current), windowStart: next }));
  const setDay = (next: string | null) => setView((v) => ({ ...(v.offeringId === offeringId ? v : current), day: next }));

  const days = useMemo(
    () =>
      Array.from({ length: SLOT_PICKER_DAYS }, (_, i) => addStudioDays(windowStart, i)).filter((d, i) => i === 0 || !lastDay || d <= lastDay),
    [windowStart, lastDay],
  );
  const { data: slots = [], isLoading, isError, refetch } = useAvailableSlots(subdomain, offeringId, {
    startDate: days[0],
    endDate: days[days.length - 1],
  }, moving);

  const byDay = useMemo(() => {
    const map = new Map<string, AvailableSlot[]>();
    for (const slot of slots) {
      const key = studioDate(new Date(slot.starts_at));
      map.set(key, [...(map.get(key) ?? []), slot]);
    }
    return map;
  }, [slots]);

  const firstFreeDay = days.find((d) => (byDay.get(d)?.length ?? 0) > 0) ?? null;
  // Nothing free in these two weeks: look further ahead, once.
  const lookAhead = !isLoading && !isError && firstFreeDay === null;
  const { data: nextSlot, isLoading: nextLoading, isError: nextError } = useNextAvailableSlot(subdomain, offeringId, lookAhead, moving);
  const nextDay = nextSlot ? studioDate(new Date(nextSlot.starts_at)) : null;

  // The chosen day, or the first day with free times.
  const activeDay = day && days.includes(day) ? day : firstFreeDay;
  const dayTimes = activeDay ? (byDay.get(activeDay) ?? []) : [];

  const weekday = new Intl.DateTimeFormat(locale, { timeZone: STUDIO_TIME_ZONE, weekday: 'short' });
  const dayNumber = new Intl.DateTimeFormat(locale, { timeZone: STUDIO_TIME_ZONE, day: 'numeric' });
  const monthShort = new Intl.DateTimeFormat(locale, { timeZone: STUDIO_TIME_ZONE, month: 'short' });
  const longDay = new Intl.DateTimeFormat(locale, {
    timeZone: STUDIO_TIME_ZONE,
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  });

  // Every time up to the last bookable day was looked at, and none is free.
  if (lastDay && lookAhead && !nextLoading && !nextError && !nextDay && lastDay <= addStudioDays(now, NEXT_SLOT_SEARCH_DAYS)) {
    return <NoTimesLeft offeringId={offeringId} lastDay={lastDay} reason="taken" />;
  }

  function jumpTo(isoDate: string) {
    setWindowStart(isoDate);
    setDay(isoDate);
  }

  return (
    <div className="space-y-4" data-testid="slot-picker">
      <section className="space-y-2" aria-labelledby="slot-picker-days">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 id="slot-picker-days" className="text-base font-semibold">
            {t('scheduling.book.pick_day')}
          </h3>
          <div className="flex gap-2">
            {windowStart > today && (
              <button
                type="button"
                className="min-h-11 rounded-full border border-gray-300 bg-white px-3 text-sm"
                onClick={() => {
                  const back = addStudioDays(windowStart, -SLOT_PICKER_DAYS);
                  setWindowStart(back < today ? today : back);
                  setDay(null);
                }}
              >
                {t('scheduling.book.earlier_days')}
              </button>
            )}
            {!(lastDay && days[days.length - 1] >= lastDay) && (
              <button
                type="button"
                className="min-h-11 rounded-full border border-gray-300 bg-white px-3 text-sm"
                onClick={() => {
                  setWindowStart(addStudioDays(windowStart, SLOT_PICKER_DAYS));
                  setDay(null);
                }}
              >
                {t('scheduling.book.later_days')}
              </button>
            )}
          </div>
        </div>
        {/* The keyboard reaches the row even when every day in it is full (all its buttons off). */}
        <ScrollBox
          label={t('scheduling.book.pick_day')}
          className="overflow-x-auto overscroll-x-contain pb-1"
          style={{ scrollbarWidth: 'thin' }}
        >
        <ul className="flex gap-2" aria-label={t('scheduling.book.pick_day')}>
          {days.map((d, i) => {
            const count = byDay.get(d)?.length ?? 0;
            const selected = d === activeDay;
            const showMonth = i === 0 || d.endsWith('-01');
            return (
              <li key={d} className="flex-none">
                <button
                  type="button"
                  disabled={isLoading || count === 0}
                  aria-pressed={selected}
                  aria-label={`${longDay.format(noonOf(d))}, ${
                    count > 0 ? t('scheduling.book.free_count', { count }) : t('scheduling.book.day_full')
                  }`}
                  onClick={() => setDay(d)}
                  className={cn(
                    'flex w-16 flex-col items-center rounded-xl border px-1 py-2 text-xs transition',
                    selected
                      ? 'border-[var(--color-primary)] bg-[var(--color-primary)] text-[var(--color-primary-foreground,#fff)]'
                      : 'border-gray-200 bg-white text-gray-600',
                    count === 0 && !selected && 'opacity-40',
                  )}
                >
                  <span>{weekday.format(noonOf(d))}</span>
                  <span className={cn('text-lg font-bold leading-tight', !selected && 'text-gray-900')}>
                    {dayNumber.format(noonOf(d))}
                  </span>
                  <span className="whitespace-nowrap">
                    {showMonth
                      ? monthShort.format(noonOf(d))
                      : count > 0
                        ? t('scheduling.book.free_count', { count })
                        : '–'}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
        </ScrollBox>
      </section>

      {isLoading && <p className="text-sm text-gray-500">{t('common.loading')}</p>}

      {isError && (
        <div className="flex flex-wrap items-center gap-2 text-sm text-red-700" role="alert">
          <span>{t('scheduling.book.availability_error_body')}</span>
          <button type="button" className="underline" onClick={() => void refetch()}>
            {t('common.try_again')}
          </button>
        </div>
      )}

      {lookAhead && (
        <div className="space-y-2 rounded-md border border-gray-200 bg-white p-3 text-sm" role="status">
          <p>{t('scheduling.book.none_these_days')}</p>
          {nextLoading ? null : nextDay ? (
            <button
              type="button"
              className="min-h-11 rounded-full border border-[var(--color-primary)] px-4 font-medium"
              onClick={() => jumpTo(nextDay)}
            >
              {t('scheduling.book.first_free', { when: longDay.format(noonOf(nextDay)) })}
            </button>
          ) : (
            <p className="text-gray-600">{t('scheduling.book.none_two_months')}</p>
          )}
        </div>
      )}

      {activeDay && dayTimes.length > 0 && (
        <section className="space-y-2" aria-labelledby="slot-picker-times">
          <h3 id="slot-picker-times" className="text-base font-semibold">
            {t('scheduling.book.pick_time_on', { day: longDay.format(noonOf(activeDay)) })}
          </h3>
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(4.5rem,1fr))] gap-2">
            {dayTimes.map((slot) => {
              const selected = selectedSlot?.starts_at === slot.starts_at;
              return (
                <li key={slot.starts_at}>
                  <button
                    type="button"
                    aria-pressed={selected}
                    onClick={() => onSelectSlot(slot)}
                    className={cn(
                      'min-h-12 w-full rounded-lg border text-base font-semibold transition',
                      selected
                        ? 'border-[var(--color-primary)] bg-[var(--color-primary)] text-[var(--color-primary-foreground,#fff)]'
                        : 'border-[var(--color-primary)] bg-white text-[var(--color-primary-ink,var(--color-primary))]',
                    )}
                  >
                    <bdi dir="ltr">{timeFormat.format(new Date(slot.starts_at))}</bdi>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}
