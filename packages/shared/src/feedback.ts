/** What a studio admin is sending: something broken, an idea, or a request for help. */
export const FEEDBACK_KINDS = ['bug', 'idea', 'help'] as const;
export type FeedbackKind = (typeof FEEDBACK_KINDS)[number];

/** Platform › Feedback shows one tab per kind, ideas first (owner, 24 Dec 2026). */
export const FEEDBACK_TABS: readonly FeedbackKind[] = ['idea', 'bug', 'help'];

/**
 * Whether a message waits for the platform owner, for the count on its tab. An idea waits
 * once the studio's version is final (or, for an idea from before the plans, while it is
 * new); a help question once its answer is ready, or when none came within
 * HELP_ANSWER_WAIT_HOURS. Bugs are fixed by themselves, so none waits.
 */
export function feedbackWaitsForOwner(
  item: { kind: FeedbackKind; status: string; idea_stage?: string | null; help_answer?: string | null; created_at?: string },
  now: Date = new Date(),
): boolean {
  if (item.kind === 'idea') return item.idea_stage ? item.idea_stage === 'with_owner' : item.status === 'new';
  if (item.kind === 'help') {
    const stage = helpStage(item);
    if (stage === 'ready') return true;
    if (stage !== 'answering') return false;
    const asked = item.created_at ? new Date(item.created_at).getTime() : 0;
    return now.getTime() - asked >= HELP_ANSWER_WAIT_HOURS * 3600_000;
  }
  return false;
}

/**
 * Help questions answered from the code (owner, 24 Dec 2026). The scheduled run writes the
 * answer and fixes the cause; the owner then sends it, edits it, replies herself or closes it.
 *
 * Sending answers to studios: owner YES, 27 Dec 2026 22:59Z ("yes to all 3", to "can the answer
 * go to them by email? You read each one and press Send yourself"). Nothing goes without her
 * press of Send answer. Set to false to switch sending off again (the server refuses it too).
 */
export const HELP_ANSWER_SENDING = true;

/** Longest answer the run or the owner may write. */
export const MAX_HELP_ANSWER_CHARS = 2000;

/** Hours a question waits for its answer before it counts as waiting for the owner anyway. */
export const HELP_ANSWER_WAIT_HOURS = 24;

export type HelpStage = 'ready' | 'answering' | 'answered';

/** Where a help question stands: answer ready for the owner, still being answered, or done. */
export function helpStage(item: { status: string; help_answer?: string | null }): HelpStage {
  if (item.status !== 'new') return 'answered';
  return item.help_answer?.trim() ? 'ready' : 'answering';
}

/** The question as the studio asked it, without the "[Ask OpalSwift: …]" label it was filed with. */
export function helpQuestionText(message: string): string {
  return message.replace(/^\s*\[Ask OpalSwift:[^\]]*\]\s*/, '');
}
