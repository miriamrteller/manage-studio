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

const studioClockFormat = new Intl.DateTimeFormat('en-GB', {
  timeZone: STUDIO_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

/** How far the studio's clock is ahead of UTC at an instant, in milliseconds. */
function studioOffsetMs(instant: Date): number {
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    Number(studioClockFormat.formatToParts(instant).find((p) => p.type === type)?.value);
  const wallClockAsUtc = Date.UTC(part('year'), part('month') - 1, part('day'), part('hour'), part('minute'), part('second'));
  return wallClockAsUtc - Math.floor(instant.getTime() / 1000) * 1000;
}

/** The instant (ISO, UTC) the studio's calendar date begins: midnight Israel time. */
export function studioDayStart(isoDate: string): string {
  const utcMidnight = Date.parse(`${isoDate}T00:00:00Z`);
  const firstGuess = utcMidnight - studioOffsetMs(new Date(utcMidnight));
  return new Date(utcMidnight - studioOffsetMs(new Date(firstGuess))).toISOString();
}

/** The studio's clock time ("16:30") at an instant. */
export function studioTimeOfDay(instant: Date): string {
  const part = (type: Intl.DateTimeFormatPartTypes) => studioClockFormat.formatToParts(instant).find((p) => p.type === type)?.value ?? '00';
  return `${part('hour')}:${part('minute')}`;
}
