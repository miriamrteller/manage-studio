import type { Release } from './releases';
import { localeFor } from '@shared/format';
import { arrivalFor, isAnnounced, isReleasedFor, reachesProvider } from '@shared/releases';

/** Studios' months and the 1st follow Israel time, whatever the browser's clock zone is. */
export { arrivalFor, isReleasedFor, monthlyArrival } from '@shared/releases';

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
  provider?: string | null,
): Release[] {
  return releases
    .filter((r) => {
      if (!isAnnounced(r) || seen.has(r.id) || !isReleasedFor(r, today, early)) return false;
      if (!reachesProvider(r, provider)) return false;
      return daysBetween(arrivalFor(r, early), today) < POPUP_DAYS;
    })
    .sort((a, b) => Number(Boolean(b.needsAction)) - Number(Boolean(a.needsAction)));
}

/** Everything this studio has had, grouped by arrival month (YYYY-MM), newest month first. */
export function historyByMonth(
  releases: readonly Release[],
  today: string,
  early: boolean,
  provider?: string | null,
): [string, Release[]][] {
  const groups = new Map<string, Release[]>();
  for (const r of releases) {
    if (!isAnnounced(r) || !isReleasedFor(r, today, early) || !reachesProvider(r, provider)) continue;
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
