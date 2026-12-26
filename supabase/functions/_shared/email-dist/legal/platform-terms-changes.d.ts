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
}
export declare const PLATFORM_TERMS_IMPORTANT_CHANGES: readonly PlatformTermsImportantChange[];
/** The version studio admins accept now: the latest important change. */
export declare function currentPlatformTermsVersion(changes?: readonly PlatformTermsImportantChange[]): string;
/** Every version an acceptance of which counts as accepting the current terms. */
export declare function platformTermsVersionsThatCount(changes?: readonly PlatformTermsImportantChange[]): string[];
//# sourceMappingURL=platform-terms-changes.d.ts.map