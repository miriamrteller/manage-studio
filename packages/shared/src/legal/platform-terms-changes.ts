/**
 * Important changes to OpalSwift's Terms of Service and DPA: the only changes
 * that ask studio admins to accept again (owner, 26 Dec 2026: "only for
 * important changes"). Small wording edits, notes and new DPA lines that don't
 * change what a studio agreed to don't ask; terms §11 promises at least 30
 * days' notice of material changes by email or in the app.
 * [[LAWYER: confirm]] which changes count as important (lawyer list row 80).
 *
 * To mark a change as important, add an entry at the END with today's date
 * (and give the 30 days' notice the terms promise). Never edit or remove an
 * entry: each id is stored with the acceptances given for it.
 *
 * Important, for example: price or how billing works, liability, ending the
 * agreement, new kinds of personal data or a new purpose, a new sub-processor
 * after the notice period, anything that takes a right away from studios.
 */
export interface PlatformTermsImportantChange {
  /** Stored as the accepted version: never change it once released. */
  id: string;
  /** Day it takes effect (UTC, yyyy-mm-dd). */
  date: string;
  /** What changed, for the team (not shown to studios). */
  what: string;
  /**
   * Earlier versions an acceptance of which still counts for this one. Only
   * the starting point has any: the version (a hash of the text) studios
   * accepted for the same words before the switch, so nobody is asked again.
   */
  alsoCounts?: readonly string[];
  /**
   * Terms §11's 30 days' notice for studios that already exist (coordinator, 26 Dec 2026):
   * a studio created before `date` is asked to accept this change only from this day
   * (yyyy-mm-dd), and sees a notice until then. New studios accept it from `date`.
   */
  existingStudiosFrom?: string;
}

/**
 * `existingStudiosFrom` while the 30 days' notice hasn't started (coordinator, 26 Dec 2026: the
 * notice banner waits for the owner's OK): studios that already exist keep their earlier version
 * and see no notice. Replace it with the day 30 days after the notice first shows.
 */
export const EXISTING_STUDIOS_NOT_YET = '9999-12-31';

export const PLATFORM_TERMS_IMPORTANT_CHANGES: readonly PlatformTermsImportantChange[] = [
  {
    id: 'terms-2026-12-26',
    date: '2026-12-26',
    what:
      'Starting point when versions moved from "any edit" to "important changes only". ' +
      'Covers the terms and DPA as they stood on 26 Dec 2026.',
    alsoCounts: ['0af1c63a-gdi'],
  },
  {
    // The opening release day (UTC). New studios accept it from this day.
    id: 'terms-2026-12-27',
    date: '2026-12-27',
    // Existing studios: not asked, and no notice, until the owner OKs the notice banner; then the
    // day 30 days after it first shows (§11).
    existingStudiosFrom: EXISTING_STUDIOS_NOT_YET,
    what:
      'OpalSwift becomes a paid service: the plan price (monthly or yearly), the 14-day free trial, ' +
      'how billing, renewal and cancelling work, the joining price, and the business now registered (PR #657).',
  },
  {
    id: 'terms-2026-12-29',
    date: '2026-12-29',
    existingStudiosFrom: EXISTING_STUDIOS_NOT_YET,
    what:
      'January launch offer replaces the old joining price: trials started by 31 January 2027 pay ' +
      '₪149 a month for 3 months then ₪229, or founding annual ₪1,788 for year 1 renewing at ₪2,388. ' +
      'From 1 February 2027 the normal price is ₪229 a month or ₪2,388 a year.',
  },
];

/** The version studio admins accept now: the latest important change. */
export function currentPlatformTermsVersion(
  changes: readonly PlatformTermsImportantChange[] = PLATFORM_TERMS_IMPORTANT_CHANGES,
): string {
  return changes[changes.length - 1].id;
}

/** Every version an acceptance of which counts as accepting the current terms. */
export function platformTermsVersionsThatCount(
  changes: readonly PlatformTermsImportantChange[] = PLATFORM_TERMS_IMPORTANT_CHANGES,
): string[] {
  const latest = changes[changes.length - 1];
  return [latest.id, ...(latest.alsoCounts ?? [])];
}

/** Pure: is this change still waiting for a studio created on `createdOn` (null: unknown, treated as existing)? */
function waitsFor(change: PlatformTermsImportantChange, createdOn: string | null, today: string): boolean {
  if (!change.existingStudiosFrom || today >= change.existingStudiosFrom) return false;
  return createdOn === null || createdOn < change.date;
}

/**
 * Pure: the change this studio must have accepted today, and every version that counts for it
 * (its own, its starting hashes, and any later change already accepted). A studio created before
 * a change with `existingStudiosFrom` keeps its earlier version until that day.
 */
export function platformTermsFor(
  createdOn: string | null,
  today: string,
  changes: readonly PlatformTermsImportantChange[] = PLATFORM_TERMS_IMPORTANT_CHANGES,
): { version: string; versionsThatCount: string[]; notice: { from: string } | null } {
  let i = changes.length - 1;
  while (i > 0 && waitsFor(changes[i], createdOn, today)) i -= 1;
  const due = changes[i];
  const later = changes.slice(i + 1);
  const waiting = later.find((c) => waitsFor(c, createdOn, today));
  return {
    version: due.id,
    versionsThatCount: [due.id, ...(due.alsoCounts ?? []), ...later.map((c) => c.id)],
    notice: waiting?.existingStudiosFrom && waiting.existingStudiosFrom !== EXISTING_STUDIOS_NOT_YET
      ? { from: waiting.existingStudiosFrom }
      : null,
  };
}
