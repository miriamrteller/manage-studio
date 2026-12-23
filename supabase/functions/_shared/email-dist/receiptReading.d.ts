/**
 * Reading an expense receipt from a photo (owner, 23 Dec 2026): the AI reads the receipt and the
 * app fills in the usual expense form, which the studio checks and saves. Used by the Edge
 * Function that calls the AI (schema, prompt, checks) and by the app (the reply's shape), so it
 * lives here once.
 *
 * VAT is only what the receipt prints: it is never worked out from the total.
 * [[ACCOUNTANT: confirm]] how exempt dealers treat it and what a licensed dealer may claim back.
 */
import type { Language } from './i18n/languages.js';
/** What the app fills in from a receipt. Anything that couldn't be read is null. */
export interface ReceiptReading {
    /** YYYY-MM-DD, never after today. */
    expenseDate: string | null;
    supplierName: string | null;
    /** Supplier's business or tax number (ח.פ. / עוסק מורשה), digits only. */
    supplierTaxId: string | null;
    /** What was paid, VAT included, in minor units (agorot). */
    totalMinor: number | null;
    /** VAT printed on the receipt, in minor units; null when the receipt shows none. */
    vatMinor: number | null;
    /** A few words on what was bought. */
    description: string | null;
    /** One of the studio's own switched-on categories, or null. */
    categoryId: string | null;
}
export interface ReceiptCategoryOption {
    id: string;
    name: string;
}
/** Images and PDFs the receipts folder accepts (expense-receipts bucket). */
export declare const RECEIPT_READ_MEDIA_TYPES: readonly ["image/jpeg", "image/png", "image/webp", "application/pdf"];
export type ReceiptReadMediaType = (typeof RECEIPT_READ_MEDIA_TYPES)[number];
/** JSON schema for the model's reply (structured output). Category is limited to the studio's ids. */
export declare function receiptReadingJsonSchema(categoryIds: readonly string[]): Record<string, unknown>;
export declare function receiptReadingSystemPrompt(language: Language, categories: readonly ReceiptCategoryOption[]): string;
/**
 * Checks the model's reply and turns it into what the form fills in. Returns null when it is not
 * a receipt or nothing could be read. `today` is the studio's day (YYYY-MM-DD).
 */
export declare function parseReceiptReading(raw: unknown, options: {
    categoryIds: readonly string[];
    today: string;
}): ReceiptReading | null;
//# sourceMappingURL=receiptReading.d.ts.map