/* @ts-self-types="./platform-terms-changes.d.ts" */
export const PLATFORM_TERMS_IMPORTANT_CHANGES = [
    {
        id: 'terms-2026-12-26',
        date: '2026-12-26',
        what: 'Starting point when versions moved from "any edit" to "important changes only". ' +
            'Covers the terms and DPA as they stood on 26 Dec 2026.',
        alsoCounts: ['0af1c63a-gdi'],
    },
];
/** The version studio admins accept now: the latest important change. */
export function currentPlatformTermsVersion() {
    return PLATFORM_TERMS_IMPORTANT_CHANGES[PLATFORM_TERMS_IMPORTANT_CHANGES.length - 1].id;
}
/** Every version an acceptance of which counts as accepting the current terms. */
export function platformTermsVersionsThatCount() {
    const latest = PLATFORM_TERMS_IMPORTANT_CHANGES[PLATFORM_TERMS_IMPORTANT_CHANGES.length - 1];
    return [latest.id, ...(latest.alsoCounts ?? [])];
}
