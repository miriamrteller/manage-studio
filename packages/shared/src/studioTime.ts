/** Every studio works in Israel time: dates and times are counted and shown in it. */
export const STUDIO_TIME_ZONE = 'Asia/Jerusalem';

const studioDateFormat = new Intl.DateTimeFormat('en-CA', {
  timeZone: STUDIO_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** The studio's calendar date (YYYY-MM-DD) at an instant, today by default. */
export function studioDate(instant: Date = new Date()): string {
  return studioDateFormat.format(instant);
}

const studioHourFormat = new Intl.DateTimeFormat('en-GB', {
  timeZone: STUDIO_TIME_ZONE,
  hour: '2-digit',
  hourCycle: 'h23',
});

/** The studio's calendar date (YYYY-MM-DD) and hour (0-23) at an instant. */
export function studioDateAndHour(instant: Date): { date: string; hour: number } {
  return { date: studioDate(instant), hour: Number(studioHourFormat.format(instant)) };
}

/** The studio's calendar month (YYYY-MM) at an instant, this month by default. */
export function studioMonth(instant: Date = new Date()): string {
  return studioDate(instant).slice(0, 7);
}

/** A calendar date (YYYY-MM-DD) moved by whole days. Noon UTC keeps it clear of DST edges. */
export function addStudioDays(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
