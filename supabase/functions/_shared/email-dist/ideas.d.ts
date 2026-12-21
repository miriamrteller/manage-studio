/**
 * Studio ideas (owner, 21 Dec 2026): a studio's idea gets a plan, the studio confirms it (or
 * suggests changes), the platform owner decides, and approved ideas are built.
 * Shared by the app and the Edge Functions (supabase/functions/_shared/ideas/).
 */
/** Where an idea stands (studio_feedback.idea_stage). */
export declare const IDEA_STAGES: readonly ["drafting", "with_studio", "with_owner", "building", "live", "declined"];
export type IdeaStage = (typeof IDEA_STAGES)[number];
/** How many times a studio may suggest changes before the plan is final. */
export declare const MAX_CHANGE_ROUNDS = 2;
/** Longest text a studio may send as suggested changes. */
export declare const MAX_CHANGE_CHARS = 1000;
/** Days a plan waits for the studio before its latest version counts as final. */
export declare const STUDIO_ANSWER_DAYS = 7;
/** Longest line the owner may add when she says Not doing. */
export declare const MAX_OWNER_NOTE_CHARS = 500;
/** A kind of business the idea suits, with how many studios on OpalSwift are that kind. */
export interface PlanFit {
    skin: string;
    name: string;
    studios: number;
}
/** The plan stored in studio_feedback.idea_plan. */
export interface IdeaPlan {
    /** For the studio, in its language: what it does, where it shows, what the studio does. */
    what: string;
    where: string;
    todo: string;
    /** The owner's check (English): kinds of business it suits (skin ids). */
    fits: string[];
    /** A reasonable addition that would help similar businesses, not only the one asking. */
    sensible: boolean;
    /** Changes something studios already rely on; breaking_note says what. */
    breaking: boolean;
    breaking_note: string;
    recommend: 'build' | 'not_doing';
    reason: string;
    /** Kind one-liner for the studio, prefilled when the owner taps Not doing. */
    decline_line: string;
    /** Filled in when the plan goes to the owner. */
    fit_counts?: PlanFit[];
}
//# sourceMappingURL=ideas.d.ts.map