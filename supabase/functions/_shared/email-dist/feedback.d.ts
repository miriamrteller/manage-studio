/** What a studio admin is sending: something broken, an idea, or a request for help. */
export declare const FEEDBACK_KINDS: readonly ["bug", "idea", "help"];
export type FeedbackKind = (typeof FEEDBACK_KINDS)[number];
/** Platform › Feedback shows one tab per kind, ideas first (owner, 24 Dec 2026). */
export declare const FEEDBACK_TABS: readonly FeedbackKind[];
/**
 * Whether a message waits for the platform owner, for the count on its tab. An idea waits
 * once the studio's version is final (or, for an idea from before the plans, while it is
 * new); a help request while it is new. Bugs are fixed by themselves, so none waits.
 */
export declare function feedbackWaitsForOwner(item: {
    kind: FeedbackKind;
    status: string;
    idea_stage?: string | null;
}): boolean;
//# sourceMappingURL=feedback.d.ts.map