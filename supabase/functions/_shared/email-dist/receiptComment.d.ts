import type { Language } from './i18n/languages.js';
import type { StudioWords } from './config/studio-words.js';
import { type ReceiptPart, type ReceiptThing } from './i18n/receipt-wording.js';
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
    /** The quote's title, for a shoot or project that has one. */
    title?: string | null;
    /** The day of the shoot, project or appointment: YYYY-MM-DD, or a full time. */
    shootDate?: string | null;
    /** Where it is, from the project's details. */
    location?: string | null;
    /** "Notes for the client" on the quote: written for the client to read. */
    quoteNotes?: string | null;
    /** The package, class or product it was for. */
    offeringName?: string | null;
    /** The payment's own name on a project ("Deposit", "Balance"). */
    label?: string | null;
    /** What the studio typed when recording it ("Album"), when nothing above says (typedWhatFor). */
    typed?: string | null;
    /** What the studio's sheet calls it, as written there ("Family", "Bat Mitzvah"). */
    sheetKind?: string | null;
    /** What the studio's sheet says of the payment itself (sheetPayOf). */
    sheetPay?: SheetPay | null;
    /** The day the money came in: YYYY-MM-DD, or a full time. */
    paidOn: string | null | undefined;
}
/** From a sheet's "Type" column: a deposit, or an album, and nothing else that is written there. */
export interface SheetPay {
    part: ReceiptPart;
    thing: ReceiptThing | null;
}
/** Pure: what the payment was for, from what is known; never a guess. */
export declare function receiptWhatFor(facts: Omit<ReceiptCommentFacts, 'paidOn'>, studio: {
    words: StudioWords;
    work: ReceiptWork;
}, language: Language): string;
/** Pure: a deposit, the balance, or a payment like any other. */
export declare function receiptPartOf(facts: Pick<ReceiptCommentFacts, 'label' | 'typed' | 'sheetPay'>): ReceiptPart;
/** Pure: a comment from what it was for and the day. */
export declare function receiptCommentFor(what: string, paidOn: string | null | undefined, language: Language, part?: ReceiptPart): string;
/**
 * Receipt settings (owner, 29 Dec 2026: "the default comment that selects the data we have for the
 * shoot"): the studio picks which details a receipt's comment starts with, in this order. A detail
 * the payment doesn't have is left out, never guessed; with none, the comment is blank (the
 * invoicing service's line then says "Payment"). Never the studio's own notes on a project: a
 * receipt goes to the client.
 */
export declare const RECEIPT_COMMENT_PARTS: readonly ["title", "payment_name", "shoot_date", "location", "quote_notes", "paid_on"];
export type ReceiptCommentPart = (typeof RECEIPT_COMMENT_PARTS)[number];
/** What a studio starts with (owner, 29 Dec 2026: "shoot date and shoot title"). */
export declare const DEFAULT_RECEIPT_COMMENT_PARTS: readonly ReceiptCommentPart[];
/** Pure: a studio's saved details, in the fixed order, unknown ones dropped. Never saved: the default. */
export declare function receiptCommentParts(saved: readonly string[] | null | undefined): ReceiptCommentPart[];
/** Pure: what it was for, only from what is known (the quote's title, the package, what was typed or the sheet says). */
export declare function receiptTitleOf(facts: Omit<ReceiptCommentFacts, 'paidOn'>): string | null;
/** Pure: the comment a payment starts with, from the details the studio chose. Blank when none is known. */
export declare function receiptComment(facts: ReceiptCommentFacts, parts: readonly string[] | null | undefined, language: Language): string;
/** What is saved on a payment that its comment is made from: one reading for the server and every screen. */
export interface PaymentForComment {
    paid_at?: string | null;
    description?: string | null;
    /** The month it paid for, "2026-11". */
    paid_for_period?: string | null;
    /** An imported payment (isImportedPayment): its own text is the sheet's shorthand, not words for a client. */
    imported?: boolean;
    offeringName?: string | null;
    /** The payment on a project it paid ("Deposit"). */
    requestLabel?: string | null;
    /** The row's other columns, for an imported payment. */
    extra?: unknown;
    /** The quotes of the shoot or project it paid for (quoteOfShoot picks one). */
    quotes?: ReadonlyArray<QuoteForComment> | null;
    /** When the shoot, project or appointment is booked. */
    shootStartsAt?: string | null;
    /** Where, from the project's details. */
    location?: string | null;
}
export interface QuoteForComment {
    title?: string | null;
    shoot_date?: string | null;
    notes?: string | null;
    status?: string | null;
    created_at?: string | null;
}
/** Pure: the quote a shoot's receipts speak of: the accepted one, else the newest. */
export declare function quoteOfShoot(quotes: ReadonlyArray<QuoteForComment> | null | undefined): QuoteForComment | null;
/** Pure: the facts a payment's comment is made from. */
export declare function paymentCommentFacts(payment: PaymentForComment, language: Language): ReceiptCommentFacts;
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
/** Pure: what the sheet says of the payment itself: known words only, never the rest of what is written there. */
export declare function sheetPayOf(extra: unknown): SheetPay | null;
//# sourceMappingURL=receiptComment.d.ts.map