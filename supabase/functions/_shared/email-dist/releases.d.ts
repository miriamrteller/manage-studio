/**
 * Every new feature studios will notice, with the day it went live. Used by the app (gates and
 * "What's new") and by Edge Functions (a feature built from a studio's idea, and the idea flow
 * itself), so it lives here once.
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
 * 5. Built from a studio's idea: set `idea` to the idea's id (Platform > Feedback), so the
 *    studio gets "Your idea is now in OpalSwift" on the day the feature reaches it.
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
    /** The studio idea (studio_feedback.id) this feature was built from. */
    idea?: string;
    /**
     * Built, but not yet seen working for real (owner rule 21 Dec 2026: nothing is claimed until
     * it is finished and works). Only OpalSwift's own studio (and the dev website) gets it, so the
     * owner can try it, and "What's new" doesn't mention it. Take the flag off, and set `liveOn`
     * to that day, once it has worked.
     */
    awaitingProof?: boolean;
    /**
     * Only studios whose receipts come from one of these providers (tenants.invoicing_provider)
     * get the feature, and only they see it in "What's new". Leave out for every studio.
     */
    invoicingProviders?: readonly string[];
}
export declare const RELEASES: readonly Release[];
/** OpalSwift's own studio always gets new features early (owner, 16 Dec 2026). */
export declare const ALWAYS_EARLY_SUBDOMAINS: ReadonlySet<string>;
/** The 1st of the month on or after a date: a feature live on 16 Dec arrives on 1 Jan. */
export declare function monthlyArrival(liveOn: string): string;
/** The day this studio gets the feature. */
export declare function arrivalFor(release: Release, early: boolean): string;
/**
 * True when the studio has the feature today. Dates compare as text (YYYY-MM-DD).
 * `ownStudio`: OpalSwift's own studio or the dev website, the only places a feature still
 * awaiting proof shows.
 */
export declare function isReleasedFor(release: Release, today: string, early: boolean, ownStudio?: boolean): boolean;
/**
 * True when the feature is meant for a studio with this invoicing provider. A release with no
 * `invoicingProviders` is for every studio; an unknown provider (still loading) gets none of the others.
 */
export declare function reachesProvider(release: Release, provider: string | null | undefined): boolean;
/** "What's new" mentions a feature only once it has been seen working. */
export declare function isAnnounced(release: Release): boolean;
/** True when the release with this id has reached the studio today (false for an unknown id). */
export declare function isReleaseIdFor(id: string, today: string, early: boolean, releases?: readonly Release[]): boolean;
//# sourceMappingURL=releases.d.ts.map