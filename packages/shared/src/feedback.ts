/** What a studio admin is sending: something broken, an idea, or a request for help. */
export const FEEDBACK_KINDS = ['bug', 'idea', 'help'] as const;
export type FeedbackKind = (typeof FEEDBACK_KINDS)[number];

/** Platform › Feedback shows one tab per kind, ideas first (owner, 24 Dec 2026). */
export const FEEDBACK_TABS: readonly FeedbackKind[] = ['idea', 'bug', 'help'];

/**
 * Whether a message waits for the platform owner, for the count on its tab. An idea waits
 * once the studio's version is final (or, for an idea from before the plans, while it is
 * new); a help request while it is new. Bugs are fixed by themselves, so none waits.
 */
export function feedbackWaitsForOwner(item: { kind: FeedbackKind; status: string; idea_stage?: string | null }): boolean {
  if (item.kind === 'idea') return item.idea_stage ? item.idea_stage === 'with_owner' : item.status === 'new';
  if (item.kind === 'help') return item.status === 'new';
  return false;
}
