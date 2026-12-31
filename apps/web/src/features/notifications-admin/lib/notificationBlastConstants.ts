export const BLAST_MAX_RECIPIENTS = 500;
export const BLAST_RECIPIENT_QUERY_MAX = 200;

/** 'offering': the people booked on one package or service (sent to the server as its 'class' scope, which takes any offering). */
export const BLAST_SCOPES = ['all', 'everyone', 'level', 'class', 'offering', 'account', 'leads'] as const;
export type BlastScope = (typeof BLAST_SCOPES)[number];
