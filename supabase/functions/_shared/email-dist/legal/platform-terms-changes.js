/* @ts-self-types="./platform-terms-changes.d.ts" */
/**
 * `existingStudiosFrom` while the 30 days' notice hasn't started (coordinator, 26 Dec 2026: the
 * notice banner waits for the owner's OK): studios that already exist keep their earlier version
 * and see no notice. Replace it with the day 30 days after the notice first shows.
 */
export const EXISTING_STUDIOS_NOT_YET = '9999-12-31';
export const PLATFORM_TERMS_IMPORTANT_CHANGES = [
    {
        id: 'terms-2026-12-26',
        date: '2026-12-26',
        what: 'Starting point when versions moved from "any edit" to "important changes only". ' +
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
        what: 'OpalSwift becomes a paid service: the plan price (monthly or yearly), the 14-day free trial, ' +
            'how billing, renewal and cancelling work, the joining price, and the business now registered (PR #657).',
    },
    {
        id: 'terms-2026-12-29',
        date: '2026-12-29',
        existingStudiosFrom: EXISTING_STUDIOS_NOT_YET,
        what: 'January launch offer replaces the old joining price: trials started by 31 January 2027 pay ' +
            '₪149 a month for 3 months then ₪229, or founding annual ₪1,788 for year 1 renewing at ₪2,388. ' +
            'From 1 February 2027 the normal price is ₪229 a month or ₪2,388 a year.',
    },
];
/** The version studio admins accept now: the latest important change. */
export function currentPlatformTermsVersion(changes = PLATFORM_TERMS_IMPORTANT_CHANGES) {
    return changes[changes.length - 1].id;
}
/** Every version an acceptance of which counts as accepting the current terms. */
export function platformTermsVersionsThatCount(changes = PLATFORM_TERMS_IMPORTANT_CHANGES) {
    const latest = changes[changes.length - 1];
    return [latest.id, ...(latest.alsoCounts ?? [])];
}
/** Pure: is this change still waiting for a studio created on `createdOn` (null: unknown, treated as existing)? */
function waitsFor(change, createdOn, today) {
    if (!change.existingStudiosFrom || today >= change.existingStudiosFrom)
        return false;
    return createdOn === null || createdOn < change.date;
}
/**
 * Pure: the change this studio must have accepted today, and every version that counts for it
 * (its own, its starting hashes, and any later change already accepted). A studio created before
 * a change with `existingStudiosFrom` keeps its earlier version until that day.
 */
export function platformTermsFor(createdOn, today, changes = PLATFORM_TERMS_IMPORTANT_CHANGES) {
    let i = changes.length - 1;
    while (i > 0 && waitsFor(changes[i], createdOn, today))
        i -= 1;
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
