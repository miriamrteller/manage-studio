import { RECEIPT_WORDING } from './i18n/receipt-wording.js';
import type { Language } from './i18n/languages.js';
import { isValidIsraeliId } from './legal/personalIdentity.js';
import { isPhoneNumber } from './signerDetails.js';

/**
 * A client's address, phone and business or ID number, on their receipts under their name (owner, 30
 * Dec 2026). The database decides which ones a receipt gets (receipt_details_of); here is how they
 * are checked while they are typed, and written on the receipt.
 *
 * The number may be a personal ID number: never log it.
 */
export type ReceiptDetail = 'address' | 'phone' | 'tax_number';
/** In the order the screens ask for them. */
export const RECEIPT_DETAILS: readonly ReceiptDetail[] = ['address', 'phone', 'tax_number'];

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
export const RECEIPT_ADDRESS_MAX = 200;

const text = (value: unknown): string | null => (typeof value === 'string' && value.trim() ? value.trim() : null);

/** Pure: what the database answered. Null when it isn't an answer. */
export function parseClientReceiptDetails(row: unknown): ClientReceiptDetails | null {
  if (!row || typeof row !== 'object' || Array.isArray(row)) return null;
  const r = row as Record<string, unknown>;
  const phone = text(r.phone);
  return {
    personId: text(r.person_id),
    name: text(r.name),
    address: text(r.address),
    phone: phone && receiptPhone(phone),
    taxNumber: text(r.tax_number),
  };
}

/** Pure: a phone as people here write it: +972505550123 is 050-555-0123. Any other stays as typed. */
export function receiptPhone(phone: string): string {
  const digits = phone.replace(/\D/g, '').replace(/^(00)?972(?=\d{8,9}$)/, '0');
  if (/^0[57]\d{8}$/.test(digits)) return `${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6)}`;
  if (/^0[2-489]\d{7}$/.test(digits)) return `${digits.slice(0, 2)}-${digits.slice(2, 5)}-${digits.slice(5)}`;
  return phone.trim();
}

/** Pure: whether what is typed so far can be saved (the database checks the same). */
export function isWholeReceiptDetail(detail: ReceiptDetail, value: string): boolean {
  switch (detail) {
    case 'address':
      return value.trim().length <= RECEIPT_ADDRESS_MAX;
    case 'phone':
      return isPhoneNumber(value);
    case 'tax_number':
      // A business number and an ID number have 9 digits and the same check digit; saved with fewer, an
      // old ID number gets its zeros in front.
      return isValidIsraeliId(value);
  }
}

/**
 * Pure: the line under the client's name. YPay's documentation takes a phone but doesn't say it is
 * printed, and its receipts do print the address, so the phone stands on the address's line (owner,
 * 30 Dec 2026: "make sure the phone number is also on the receipt", "not on the comment").
 */
export function receiptAddressLine(
  details: { address?: string | null; phone?: string | null } | null | undefined,
  language: Language,
): string | null {
  const phone = details?.phone?.trim();
  const parts = [
    details?.address?.trim(),
    phone && RECEIPT_WORDING[language].phone.replace('{phone}', receiptPhone(phone)),
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(' · ') : null;
}
