import type { Language } from './i18n/languages.js';
import type { StudioWords } from './config/studio-words.js';
/**
 * The comment on a receipt (owner, 29 Dec 2026: "prefilled editable also for old docs, for sure for
 * new shoots"): what was paid for and the day the money came in, in the receipt's language. One rule
 * for every receipt: money recorded here, payments from an imported sheet, and card payments. The
 * studio can change it until the receipt is made.
 */
/** The longest comment kept (the database checks the same). */
export declare const RECEIPT_COMMENT_MAX = 200;
/** How this studio works, for when nothing more is known about a payment. */
export type ReceiptWork = 'project' | 'appointment' | 'classes';
export interface ReceiptCommentFacts {
    /** The package, class or product it was for. */
    offeringName?: string | null;
    /** The payment's own name on a project ("Deposit", "Balance"). */
    label?: string | null;
    /** What the studio typed when recording it ("Album"), when nothing above says (typedWhatFor). */
    typed?: string | null;
    /** What the studio's sheet calls it, as written there ("Family", "Bat Mitzvah"). */
    sheetKind?: string | null;
    /** The day the money came in: YYYY-MM-DD, or a full time. */
    paidOn: string | null | undefined;
}
/** Pure: what the payment was for, from what is known; never a guess. */
export declare function receiptWhatFor(facts: Omit<ReceiptCommentFacts, 'paidOn'>, studio: {
    words: StudioWords;
    work: ReceiptWork;
}, language: Language): string;
/** Pure: a comment from what it was for and the day. */
export declare function receiptCommentFor(what: string, paidOn: string | null | undefined, language: Language): string;
/** Pure: the comment a payment starts with. */
export declare function receiptComment(facts: ReceiptCommentFacts, studio: {
    words: StudioWords;
    work: ReceiptWork;
}, language: Language): string;
/** Pure: the work word for a studio's ways of working (Settings > How you work). */
export declare function receiptWorkOf(modes: {
    projects: boolean;
    appointments: boolean;
    classes: boolean;
}): ReceiptWork;
/** Pure: what the studio typed on a payment, or null when the text is OpalSwift's own. */
export declare function typedWhatFor(description: string | null | undefined): string | null;
/** Pure: "2026-11" as the month in words, for a monthly payment. */
export declare function receiptMonth(period: string | null | undefined, language: Language): string | null;
/** Pure: what the studio's sheet calls the work, from a column that is headed so. Null when no column says. */
export declare function sheetKindOf(extra: unknown): string | null;
//# sourceMappingURL=receiptComment.d.ts.map