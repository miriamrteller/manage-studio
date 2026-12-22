import { STUDIO_TIME_ZONE, addStudioDays, studioDate } from '@shared/studioTime';

const minutesFormat = new Intl.DateTimeFormat('en-GB', {
  timeZone: STUDIO_TIME_ZONE,
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

/** Minutes since midnight, studio time, at an instant. */
export function studioMinutes(iso: string): number {
  const [h, m] = minutesFormat.format(new Date(iso)).split(':').map(Number);
  return (h % 24) * 60 + m;
}

/** "09:30" (studio time) at an instant. */
export function studioClock(iso: string): string {
  return minutesFormat.format(new Date(iso));
}

/** Day of the week (0 = Sunday) of a calendar date. */
export function weekdayOfDate(isoDate: string): number {
  return new Date(`${isoDate}T12:00:00Z`).getUTCDay();
}

/** The Sunday that starts the week of a date (Israel weeks start on Sunday). */
export function weekStartOf(isoDate: string = studioDate()): string {
  return addStudioDays(isoDate, -weekdayOfDate(isoDate));
}

/** The seven dates of the week that starts on `sunday`. */
export function weekDays(sunday: string): string[] {
  return Array.from({ length: 7 }, (_, i) => addStudioDays(sunday, i));
}

/**
 * A safe instant range around some dates, for loading events: a day either side covers the
 * studio's time zone, and events are then kept by their studio date.
 */
export function loadRange(firstDay: string, lastDay: string): { start: Date; end: Date } {
  return {
    start: new Date(`${addStudioDays(firstDay, -1)}T00:00:00Z`),
    end: new Date(`${addStudioDays(lastDay, 2)}T00:00:00Z`),
  };
}

/** The hours a week or day shows: 08:00 to 20:00, widened to fit what is on. */
export function visibleHours(minutes: Array<{ start: number; end: number }>): { first: number; last: number } {
  let first = 8;
  let last = 20;
  for (const m of minutes) {
    first = Math.min(first, Math.floor(m.start / 60));
    last = Math.max(last, Math.ceil(m.end / 60));
  }
  return { first: Math.max(0, first), last: Math.min(24, Math.max(last, first + 1)) };
}
