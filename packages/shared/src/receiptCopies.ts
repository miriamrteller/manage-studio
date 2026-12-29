/**
 * Receipts for your accountant (owner, 24 and 26 Dec 2026).
 *
 * Takbull gives OpalSwift no link or file for a receipt (https://api.takbull.co.il/ApiDocs:
 * DocumentApi/Create returns its number and id only). But Takbull can email a copy of every
 * document to the business (UpdateDocumentSettings: EmailDocumentToMerchantAsCopy +
 * MerchantEmailToSendCopy), and that copy carries the receipt as a PDF named
 * "Invoice <number> <dd/mm/yyyy>.pdf" (seen on HQ's copies, 24 and 26 Dec 2026).
 *
 * So each studio has a private address, receipts-<token>@<platform domain>, set as Takbull's copy
 * address. The email worker passes the copy to client-pay-direct ("email_in"), which saves the PDF
 * on the one payment of THAT studio with that receipt number. Anything else is kept aside and
 * never shown. The studio still gets its own copy when it asked for one: we pass it on.
 *
 * The rules are written once here; the worker, the Edge Functions and the app use them.
 */
import { RECEIPTS_ADDRESS_PREFIX } from './emailReplies.js';

/** Its entry in the release list: shown on OpalSwift's own studio until proven there. */
export const RECEIPTS_FOR_ACCOUNTANT_RELEASE_ID = 'receipts_for_accountant';

/** The same download for YPay studios, whose receipts have their own links (no proof to wait for). */
export const RECEIPTS_FOR_ACCOUNTANT_YPAY_RELEASE_ID = 'receipts_for_accountant_ypay';

/** Only Takbull's own mail is read as a receipt copy. */
export const RECEIPT_COPY_SENDER_DOMAINS: readonly string[] = ['takbull.co.il'];

/** A copy that matches no payment yet (it can arrive before the payment's notice) is tried again for this long. */
export const RECEIPT_COPY_RETRY_HOURS = 72;

/** Receipts bigger than this are not a receipt (a Takbull receipt is a few hundred KB). */
export const RECEIPT_COPY_MAX_BYTES = 10 * 1024 * 1024;

export function receiptsAddress(token: string, domain: string): string {
  return `${RECEIPTS_ADDRESS_PREFIX}${token}@${domain}`;
}

/** Pure: true when the address is this studio's private receipts address (any letter case). */
export function isReceiptsAddress(address: string | null | undefined, token: string | null | undefined, domain: string | null | undefined): boolean {
  if (!token || !domain) return false;
  return String(address ?? '').trim().toLowerCase() === receiptsAddress(token, domain).toLowerCase();
}

/** Pure: whether the sender is the invoicing service itself. */
export function isReceiptCopySender(from: string | null | undefined): boolean {
  const text = String(from ?? '').trim().toLowerCase();
  const m = text.match(/<([^>]+)>/);
  const address = (m ? m[1] : text).trim();
  const domain = address.split('@')[1] ?? '';
  return RECEIPT_COPY_SENDER_DOMAINS.some((d) => domain === d || domain.endsWith(`.${d}`));
}

/**
 * Pure: the receipt number in a copy's file name, e.g. "Invoice 60001 26/12/2026.pdf" -> "60001".
 * The first whole number that isn't part of a date. Null when the file isn't a PDF or has none.
 */
export function receiptNumberFromFilename(filename: string | null | undefined): string | null {
  const name = String(filename ?? '').trim();
  if (!/\.pdf$/i.test(name)) return null;
  const base = name.replace(/\.pdf$/i, '');
  for (const m of base.matchAll(/\d+(?:[./-]\d+)*/g)) {
    if (/[./-]/.test(m[0])) continue; // a date
    return m[0].replace(/^0+(?=\d)/, '');
  }
  return null;
}

export interface ReceiptCopyCandidate {
  id: string;
  external_document_number: string | null;
  document_pdf_path: string | null;
}

export type ReceiptCopyMatch =
  | { kind: 'match'; paymentId: string }
  /** Already has its file: nothing to do. */
  | { kind: 'already_saved'; paymentId: string }
  /** No payment with that number yet: tried again later. */
  | { kind: 'not_yet' }
  /** More than one payment has that number: never guessed. */
  | { kind: 'ambiguous' };

/** Pure: which of the studio's payments a copy belongs to. Numbers compare without leading zeros. */
export function matchReceiptCopy(number: string, candidates: readonly ReceiptCopyCandidate[]): ReceiptCopyMatch {
  const norm = (v: string | null) => String(v ?? '').trim().replace(/^0+(?=\d)/, '');
  const hits = candidates.filter((c) => norm(c.external_document_number) === norm(number));
  if (hits.length === 0) return { kind: 'not_yet' };
  if (hits.length > 1) return { kind: 'ambiguous' };
  return hits[0].document_pdf_path ? { kind: 'already_saved', paymentId: hits[0].id } : { kind: 'match', paymentId: hits[0].id };
}

/**
 * A downloaded receipt's file name (owner, 29 Dec 2026): "receipt number - client - what was paid
 * for" (the package for a project or shoot, the class or item otherwise). A part that isn't known
 * is left out, never guessed; with none known it is just the word. Hebrew is kept; characters
 * Windows won't take are removed, and the name stays short enough to unzip anywhere.
 */
export function receiptFileName(input: { number: string | null; client: string | null; item: string | null; word: string }): string {
  const clean = (v: string | null) => (v ?? '').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/[. ]+$/, '');
  const parts = [clean(input.number), clean(input.client), clean(input.item)].filter(Boolean);
  const name = parts.length ? parts.join(' - ') : clean(input.word);
  return `${name.slice(0, 100).trim()}.pdf`;
}
