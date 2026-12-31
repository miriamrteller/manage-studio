import type { Language } from './languages.js';
/** What the money was: a payment, a deposit before the work, or what was left to pay after it. */
export type ReceiptPart = 'payment' | 'deposit' | 'balance';
/** Things a business is paid for that aren't its main work, when its sheet says so. */
export type ReceiptThing = 'album' | 'editing' | 'prints' | 'travel' | 'teaching' | 'lesson' | 'coaching' | 'workshop' | 'consultation';
/** The words of a receipt's comment (receiptComment.ts), in every language. A new language adds its own here. */
export interface ReceiptWording {
    comment: Record<ReceiptPart, string>;
    /** When the day isn't known. */
    noDate: Record<ReceiptPart, string>;
    /** "The day the money came in", as one detail of a comment chosen in Receipt settings. */
    received: string;
    /** The client's phone, beside their address. */
    phone: string;
    month: 'numeric' | 'long';
    /** What it was for when nothing more is known; the studio's own word goes in (config/studio-words.ts). */
    work: Record<'project' | 'appointment' | 'classes', string>;
    things: Record<ReceiptThing, string>;
    /** How a studio's sheet heads the column that says what the work was. */
    sheetHeadings: string;
    /** How a sheet heads the column that says what kind of payment it was ("deposit", "album"). */
    payHeadings: string;
    /** Words looked for in that column, and in a payment's own name. Only these are ever used from it, never the rest of what is written there. */
    known: Record<Exclude<ReceiptPart, 'payment'> | ReceiptThing, string>;
}
export declare const RECEIPT_WORDING: Record<Language, ReceiptWording>;
//# sourceMappingURL=receipt-wording.d.ts.map