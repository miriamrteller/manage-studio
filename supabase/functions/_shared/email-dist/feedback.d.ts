/** What a studio admin is sending: something broken, an idea, or a request for help. */
export declare const FEEDBACK_KINDS: readonly ["bug", "idea", "help"];
export type FeedbackKind = (typeof FEEDBACK_KINDS)[number];
/** Platform › Feedback shows one tab per kind, ideas first (owner, 24 Dec 2026). */
export declare const FEEDBACK_TABS: readonly FeedbackKind[];
/**
 * Whether a message waits for the platform owner, for the count on its tab. An idea waits
 * once the studio's version is final (or, for an idea from before the plans, while it is
 * new); a help question once its answer is ready, or when none came within
 * HELP_ANSWER_WAIT_HOURS. Bugs are fixed by themselves, so none waits.
 */
export declare function feedbackWaitsForOwner(item: {
    kind: FeedbackKind;
    status: string;
    idea_stage?: string | null;
    help_answer?: string | null;
    created_at?: string;
}, now?: Date): boolean;
/**
 * Help questions answered from the code (owner, 24 Dec 2026). The scheduled run writes the
 * answer and fixes the cause; the owner then sends it, edits it, replies herself or closes it.
 *
 * Sending answers to studios waits for the owner's own yes (27 Dec 2026: her yes covered only
 * the bug emails). Until then Send answer shows but is off, and the server refuses it too.
 */
export declare const HELP_ANSWER_SENDING = false;
/** Longest answer the run or the owner may write. */
export declare const MAX_HELP_ANSWER_CHARS = 2000;
/** Hours a question waits for its answer before it counts as waiting for the owner anyway. */
export declare const HELP_ANSWER_WAIT_HOURS = 24;
export type HelpStage = 'ready' | 'answering' | 'answered';
/** Where a help question stands: answer ready for the owner, still being answered, or done. */
export declare function helpStage(item: {
    status: string;
    help_answer?: string | null;
}): HelpStage;
/** The question as the studio asked it, without the "[Ask OpalSwift: …]" label it was filed with. */
export declare function helpQuestionText(message: string): string;
//# sourceMappingURL=feedback.d.ts.map