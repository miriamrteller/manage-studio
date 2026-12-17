import type { Release } from './releases';
import { localeFor } from '@shared/format';

/** Studios' months and the 1st follow Israel time, whatever the browser's clock zone is. */
export const RELEASE_TIME_ZONE = 'Asia/Jerusalem';

/** Today's date in Israel as YYYY-MM-DD. */
export function israelToday(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: RELEASE_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

/** The 1st of the month on or after a date: a feature live on 16 Dec arrives on 1 Jan. */
export function monthlyArrival(liveOn: string): string {
  const [y, m, d] = liveOn.split('-').map(Number);
  if (d === 1) return liveOn;
  const next = m === 12 ? { y: y + 1, m: 1 } : { y, m: m + 1 };
  return `${next.y}-${String(next.m).padStart(2, '0')}-01`;
}

/** The day this studio gets the feature. */
export function arrivalFor(release: Release, early: boolean): string {
  return early || release.gated === false ? release.liveOn : monthlyArrival(release.liveOn);
}

/** True when the studio has the feature today. Dates compare as text (YYYY-MM-DD). */
export function isReleasedFor(release: Release, today: string, early: boolean): boolean {
  return today >= arrivalFor(release, early);
}

/** Days from a to b (both YYYY-MM-DD). */
function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}

/** How long a new item keeps popping up for someone who hasn't seen it yet. */
export const POPUP_DAYS = 31;

/**
 * Items for the "What's new" popup: arrived for this studio within the last month and not
 * yet seen by this person. Items that need the studio to act come first. A studio with early
 * features off sees no arrival dates but the 1st, so its popup comes once a month.
 */
export function popupItems(
  releases: readonly Release[],
  today: string,
  early: boolean,
  seen: ReadonlySet<string>,
): Release[] {
  return releases
    .filter((r) => {
      if (seen.has(r.id) || !isReleasedFor(r, today, early)) return false;
      return daysBetween(arrivalFor(r, early), today) < POPUP_DAYS;
    })
    .sort((a, b) => Number(Boolean(b.needsAction)) - Number(Boolean(a.needsAction)));
}

/** Everything this studio has had, grouped by arrival month (YYYY-MM), newest month first. */
export function historyByMonth(
  releases: readonly Release[],
  today: string,
  early: boolean,
): [string, Release[]][] {
  const groups = new Map<string, Release[]>();
  for (const r of releases) {
    if (!isReleasedFor(r, today, early)) continue;
    const month = arrivalFor(r, early).slice(0, 7);
    groups.set(month, [...(groups.get(month) ?? []), r]);
  }
  return [...groups.entries()].sort(([a], [b]) => (a < b ? 1 : -1));
}

/** "January 2027" / "ינואר 2027" for a YYYY-MM month. */
export function monthName(month: string, language: string): string {
  const [y, m] = month.split('-').map(Number);
  return new Intl.DateTimeFormat(localeFor(language), {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(y, m - 1, 15)));
}
