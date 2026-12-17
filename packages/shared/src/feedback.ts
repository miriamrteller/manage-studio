/** What a studio admin is sending: something broken, an idea, or a request for help. */
export const FEEDBACK_KINDS = ['bug', 'idea', 'help'] as const;
export type FeedbackKind = (typeof FEEDBACK_KINDS)[number];
