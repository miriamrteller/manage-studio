/**
 * Payment screenshots that arrive by email (owner, 24 Dec 2026).
 *
 * Two inbound addresses on the platform email domain, both caught by the Email Routing
 * catch-all (workers/lead-email-ingest):
 *   reply-<token>@     the private Reply-To of an email that asks for money. The token names
 *                      the payment, so the picture is saved on it. The whole reply is passed
 *                      on to the studio's inbox.
 *   payments-<studio>@ the studio's own forwarding address, for a screenshot that came on
 *                      WhatsApp or in a new email. The picture waits in Finance › Payments
 *                      until the studio picks whose payment it is.
 *
 * Nothing here marks anything paid: the studio still confirms.
 * The worker, the Edge Functions and the app all use these rules.
 */
import { isProofImageType, PROOF_MAX_BYTES, type ProofImageType } from './paymentMethods.js';

/**
 * Its entry in the release list (releases.ts): emails get the reply address, and the app shows
 * the payments address, only once it has reached the studio. The entry is added only after the
 * email worker that receives these addresses is live, so no reply can reach an old worker.
 */
export const EMAIL_REPLY_RELEASE_ID = 'email_reply_screenshots';

export const REPLY_ADDRESS_PREFIX = 'reply-';
export const PAYMENTS_ADDRESS_PREFIX = 'payments-';
/** A studio's private address for its invoicing service's copy of every receipt (receiptCopies.ts). */
export const RECEIPTS_ADDRESS_PREFIX = 'receipts-';

/** 24 characters of base32 (a-z, 2-7): 120 random bits, can't be guessed. */
export const REPLY_TOKEN_PATTERN = /^[a-z2-7]{24}$/;
const BASE32 = 'abcdefghijklmnopqrstuvwxyz234567';

/** A new reply token from the given random bytes (24 of them). */
export function replyTokenFromBytes(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < 24; i++) out += BASE32[(bytes[i] ?? 0) & 31];
  return out;
}

export function replyAddress(token: string, domain: string): string {
  return `${REPLY_ADDRESS_PREFIX}${token}@${domain}`;
}

export function paymentsAddress(subdomain: string, domain: string): string {
  return `${PAYMENTS_ADDRESS_PREFIX}${subdomain}@${domain}`;
}

export type InboundAddress =
  | { kind: 'reply'; token: string }
  | { kind: 'payments'; subdomain: string }
  | { kind: 'receipts'; token: string };

/** Pure: what an inbound address is for, or null when it is neither kind. */
export function parseInboundAddress(to: string | null | undefined): InboundAddress | null {
  const local = String(to ?? '').trim().toLowerCase().split('@')[0] ?? '';
  if (local.startsWith(REPLY_ADDRESS_PREFIX)) {
    const token = local.slice(REPLY_ADDRESS_PREFIX.length);
    return REPLY_TOKEN_PATTERN.test(token) ? { kind: 'reply', token } : null;
  }
  if (local.startsWith(RECEIPTS_ADDRESS_PREFIX)) {
    const token = local.slice(RECEIPTS_ADDRESS_PREFIX.length);
    return REPLY_TOKEN_PATTERN.test(token) ? { kind: 'receipts', token } : null;
  }
  if (local.startsWith(PAYMENTS_ADDRESS_PREFIX)) {
    const subdomain = local.slice(PAYMENTS_ADDRESS_PREFIX.length);
    return /^[a-z0-9-]+$/.test(subdomain) ? { kind: 'payments', subdomain } : null;
  }
  return null;
}

/**
 * Pictures smaller than this are logos and signature images, not screenshots of a payment.
 * A phone screenshot is far bigger.
 */
export const SCREENSHOT_MIN_BYTES = 20 * 1024;

export interface InboundFile {
  filename: string;
  contentType: string;
  size: number;
}

/**
 * Pure: which attached file is the payment screenshot, or -1 when none is. A PNG, JPEG or
 * WebP picture of at least SCREENSHOT_MIN_BYTES and at most PROOF_MAX_BYTES (the same limit
 * as an upload). With several, the biggest: a forwarded thread can carry small pictures too.
 */
export function pickScreenshot(files: readonly InboundFile[]): number {
  let best = -1;
  files.forEach((f, i) => {
    const type = f.contentType.toLowerCase().split(';')[0].trim();
    if (!isProofImageType(type)) return;
    if (f.size < SCREENSHOT_MIN_BYTES || f.size > PROOF_MAX_BYTES) return;
    if (best === -1 || f.size > files[best].size) best = i;
  });
  return best;
}

export type { ProofImageType };

/** Pure: an email address made comparable (trimmed, lower case, "Name <a@b>" unwrapped). */
export function plainAddress(value: string | null | undefined): string {
  const text = String(value ?? '').trim();
  const m = text.match(/<([^>]+)>/);
  return (m ? m[1] : text).trim().toLowerCase();
}

/** Pure: true when `from` is one of the known addresses. */
export function isKnownSender(from: string | null | undefined, known: readonly (string | null | undefined)[]): boolean {
  const f = plainAddress(from);
  if (!f) return false;
  return known.some((k) => plainAddress(k) === f);
}

/**
 * Pure: which owed client a forwarded screenshot is most likely about: the only client whose
 * name appears in the email's subject or text. Null when none or more than one does, so the
 * studio picks. Names shorter than 3 letters are ignored.
 */
export function guessClientFromText<T extends { personId: string; personName: string }>(
  text: string | null | undefined,
  clients: readonly T[],
): string | null {
  const hay = String(text ?? '').toLowerCase();
  if (!hay) return null;
  const hits = new Set<string>();
  for (const c of clients) {
    const name = c.personName.trim().toLowerCase();
    if (name.length >= 3 && hay.includes(name)) hits.add(c.personId);
  }
  return hits.size === 1 ? [...hits][0] : null;
}
