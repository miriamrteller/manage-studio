import type { Language } from './languages.js';
/** The words of a receipt's comment (receiptComment.ts), in every language. A new language adds its own here. */
export interface ReceiptWording {
    comment: string;
    /** When the day isn't known. */
    noDate: string;
    month: 'numeric' | 'long';
    /** What it was for when nothing more is known; the studio's own word goes in (config/studio-words.ts). */
    work: Record<'project' | 'appointment' | 'classes', string>;
    /** How a studio's sheet heads the column that says what the work was. */
    sheetHeadings: string;
}
export declare const RECEIPT_WORDING: Record<Language, ReceiptWording>;
//# sourceMappingURL=receipt-wording.d.ts.map