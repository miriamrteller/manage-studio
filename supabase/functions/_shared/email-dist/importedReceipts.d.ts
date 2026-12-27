/**
 * Finance -> Import -> "Send receipt": at most this many rows per request. Each row waits for
 * its receipt to be issued and emailed (a few seconds each), and an Edge Function must answer
 * within 150 seconds on the Free plan (https://supabase.com/docs/guides/functions/limits), so
 * a group stays small enough to finish well inside that (27 Dec 2026: was 50).
 */
export declare const MAX_RECEIPTS_PER_REQUEST = 10;
//# sourceMappingURL=importedReceipts.d.ts.map