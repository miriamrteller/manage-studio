import { studioDate } from '@shared/studioTime';

/**
 * What a client's page shows first for projects and bookings (owner, 29 Dec 2026): the next one,
 * and with nothing ahead, the latest one. Everything else opens with one press. One rule for every
 * kind of business.
 */
export interface ComingUp<T> {
  /** The one shown: the next one ahead, else the latest past one. Null when there are none. */
  first: T | null;
  /** True when `first` is still ahead (or has no date yet). */
  ahead: boolean;
  /** The others: still ahead first (soonest first), then past (latest first). */
  rest: T[];
  /** True when nothing in `rest` is still ahead. */
  restIsPast: boolean;
}

export interface ComingUpFacts<T> {
  /** When it takes place (ISO), or null when no date is set. */
  startsAt: (item: T) => string | null;
  /** Cancelled, or finished: never shown as coming up. */
  over: (item: T) => boolean;
  /** Cancelled: shown first only when there is nothing else. */
  cancelled: (item: T) => boolean;
}

/** Pure. Something later today, or earlier today, is still today's: it stays ahead until midnight. */
export function comingUp<T>(items: readonly T[], facts: ComingUpFacts<T>, now: Date = new Date()): ComingUp<T> {
  const today = studioDate(now);
  const isAhead = (item: T): boolean => {
    if (facts.over(item) || facts.cancelled(item)) return false;
    const at = facts.startsAt(item);
    return at === null || studioDate(new Date(at)) >= today;
  };
  const time = (item: T): number => {
    const at = facts.startsAt(item);
    return at === null ? Number.POSITIVE_INFINITY : new Date(at).getTime();
  };
  const soonest = (a: T, b: T) => (time(a) === time(b) ? 0 : time(a) - time(b));
  // No date sorts last among what is ahead, and last among the past too.
  const latest = (a: T, b: T) => {
    const ta = time(a) === Number.POSITIVE_INFINITY ? Number.NEGATIVE_INFINITY : time(a);
    const tb = time(b) === Number.POSITIVE_INFINITY ? Number.NEGATIVE_INFINITY : time(b);
    return ta === tb ? 0 : tb - ta;
  };
  const ahead = items.filter(isAhead).sort(soonest);
  const past = items.filter((item) => !isAhead(item)).sort(latest);
  if (ahead.length > 0) {
    return { first: ahead[0], ahead: true, rest: [...ahead.slice(1), ...past], restIsPast: ahead.length === 1 };
  }
  const first = past.find((item) => !facts.cancelled(item)) ?? past[0] ?? null;
  return { first, ahead: false, rest: past.filter((item) => item !== first), restIsPast: true };
}

export interface PageSection {
  id: string;
  /** Something is still ahead in it (or, for classes, the client is in one now). */
  ahead: boolean;
  /** It has anything at all. */
  filled: boolean;
}

/**
 * Pure: which sections sit at the top of a client's page and which below the payments. What is
 * ahead leads, then what has anything; an empty section waits below, so a beauty room's bookings
 * are never under an empty Projects. With nothing anywhere, the studio's first way of working
 * stays on top, with its button to start one.
 */
export function placeSections<T extends PageSection>(sections: readonly T[]): { top: T[]; below: T[] } {
  const rank = (s: T) => (s.ahead ? 0 : 1);
  const top = sections.filter((s) => s.filled).sort((a, b) => rank(a) - rank(b));
  if (top.length === 0) return { top: sections.slice(0, 1), below: sections.slice(1) };
  return { top, below: sections.filter((s) => !s.filled) };
}
