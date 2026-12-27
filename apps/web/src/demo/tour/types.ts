import type { Language } from '@shared/i18n/languages';

/** Words in the example studio's languages (shown with pickText). In a tip, {t:key} is the app's own words for that key (a button's name). */
export type Words = Partial<Record<Language, string>>;

/** What the tour knows about the visitor's actions since the tour began. */
export interface TourFacts {
  /** Edge Functions and RPCs that ran without error, plus `write:<table>` for every write. */
  actions: ReadonlySet<string>;
  view: 'admin' | 'client' | 'signed-out';
  /** The app page, e.g. /admin/bookings/diary. */
  path: string;
  /** The whole address after #, with its ?query (e.g. /pay/…?result=success). */
  hash: string;
}

/** One place the tour points at: the first match wins, later hints in a step before earlier ones. */
export interface TourHint {
  /** The element to light up, or null when it isn't on the screen. */
  find: () => Element | null;
  tip: Words;
  /** Fills in the form the visitor is about to save (runs once per element). */
  prefill?: (el: Element) => void;
}

export interface TourStep {
  who: Words;
  /** One line for the side list. */
  text: Words;
  /** Who the visitor is in this step, and the page it starts on (none: the page the last step led to). */
  view: 'admin' | 'client';
  start?: string;
  /** Later hints win: list them in the order the visitor meets them. */
  hints: TourHint[];
  /** The step is done once this is true. A step without it ends with the tip's Next button. */
  done?: (facts: TourFacts) => boolean;
}

export interface Tour {
  /** The studio's wording overlay (i18n/verticalNamespace.ts), so the tour names buttons as the screens do. */
  namespace?: string;
  steps: TourStep[];
}
