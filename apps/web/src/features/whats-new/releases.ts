/**
 * Every new feature studios will notice, with the day it went live.
 *
 * "Get new features early" (owner, 16 Dec 2026): a studio with it ON gets each feature on
 * its `liveOn` day. A studio with it OFF (the default) gets it on the 1st of the next month,
 * together with that month's "What's new". Fixes are never listed here: they reach every
 * studio straight away.
 *
 * How to add a feature (see CLAUDE.md, "New features"):
 * 1. Add an entry here with the day it goes live (Israel date, YYYY-MM-DD).
 * 2. Add its words in EN and HE: whats_new.items.<id>.title and .body (short: one line each),
 *    plus .action when `needsAction` is set (what the studio must do).
 * 3. Show the feature only when useIsReleased('<id>') is true, unless `gated` is false.
 * 4. Optional: `tour` names a help guide (features/help/helpTopics) for "Show me".
 */
export interface Release {
  /** Stable id: i18n key part, so letters, digits and underscores only. */
  id: string;
  /** Israel date the feature went live for early studios (YYYY-MM-DD). */
  liveOn: string;
  /** Help guide id for "Show me" (a guided tour that only points). */
  tour?: string;
  /** The change needs the studio to do something; shown first, in a warning box. */
  needsAction?: boolean;
  /**
   * False when the feature can't wait for the 1st (e.g. the early switch itself, or a change
   * every studio needs at once): it is only listed in "What's new", never held back.
   */
  gated?: boolean;
}

export const RELEASES: readonly Release[] = [
  { id: 'early_features', liveOn: '2026-12-16', gated: false },
  { id: 'owed_to_you', liveOn: '2026-12-16' },
  { id: 'special_price_now', liveOn: '2026-12-16' },
  { id: 'studio_this_week', liveOn: '2026-12-17' },
  { id: 'edit_emails', liveOn: '2026-12-17' },
  // Paying a month in parts (owner, 17 Dec 2026): it fixes money being forgotten, so it can't wait.
  { id: 'part_payments', liveOn: '2026-12-17', gated: false },
  { id: 'own_price', liveOn: '2026-12-17' },
  // Health fund apps (owner, 22 Dec 2026): sports or fitness studios only, off until the studio switches it on.
  { id: 'health_fund_apps', liveOn: '2026-12-22' },
];
