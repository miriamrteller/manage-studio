/* @ts-self-types="./platform-terms-changes.d.ts" */
export const PLATFORM_TERMS_IMPORTANT_CHANGES = [
    {
        id: 'terms-2026-12-26',
        date: '2026-12-26',
        what: 'Starting point when versions moved from "any edit" to "important changes only". ' +
            'Covers the terms and DPA as they stood on 26 Dec 2026.',
        alsoCounts: ['0af1c63a-gdi'],
    },
    {
        // Set the id and date to the opening release day (UTC) before merging.
        id: 'terms-2026-12-27',
        date: '2026-12-27',
        // Opening day + 30 (§11). Set together with id and date on the opening day.
        existingStudiosFrom: '2027-01-26',
        what: 'OpalSwift becomes a paid service: the plan price (monthly or yearly), the 14-day free trial, ' +
            'how billing, renewal and cancelling work, and the business now registered (PR #657).',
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
        notice: waiting?.existingStudiosFrom ? { from: waiting.existingStudiosFrom } : null,
    };
}
