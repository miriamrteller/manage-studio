import type { Language } from './i18n/languages.js';
/**
 * A client's address, phone and business or ID number, on their receipts under their name (owner, 30
 * Dec 2026). The database decides which ones a receipt gets (receipt_details_of); here is how they
 * are checked while they are typed, and written on the receipt.
 *
 * The number may be a personal ID number: never log it.
 */
export type ReceiptDetail = 'address' | 'phone' | 'tax_number';
/** In the order the screens ask for them. */
export declare const RECEIPT_DETAILS: readonly ReceiptDetail[];
export interface ClientReceiptDetails {
    /** Whose they are: for a child, the parent who holds the family account. */
    personId: string | null;
    /** Their name: the one a number belongs to. */
    name: string | null;
    address: string | null;
    phone: string | null;
    taxNumber: string | null;
}
/** The longest address kept (the database checks the same). */
export declare const RECEIPT_ADDRESS_MAX = 200;
/** Pure: what the database answered. Null when it isn't an answer. */
export declare function parseClientReceiptDetails(row: unknown): ClientReceiptDetails | null;
/** Pure: a phone as people here write it: +972505550123 is 050-555-0123. Any other stays as typed. */
export declare function receiptPhone(phone: string): string;
/** Pure: whether what is typed so far can be saved (the database checks the same). */
export declare function isWholeReceiptDetail(detail: ReceiptDetail, value: string): boolean;
/**
 * Pure: the line under the client's name. YPay's documentation takes a phone but doesn't say it is
 * printed, and its receipts do print the address, so the phone stands on the address's line (owner,
 * 30 Dec 2026: "make sure the phone number is also on the receipt", "not on the comment").
 */
export declare function receiptAddressLine(details: {
    address?: string | null;
    phone?: string | null;
} | null | undefined, language: Language): string | null;
//# sourceMappingURL=clientReceiptDetails.d.ts.map