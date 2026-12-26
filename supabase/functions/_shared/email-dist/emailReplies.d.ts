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
import { type ProofImageType } from './paymentMethods.js';
/**
 * Its entry in the release list (releases.ts): emails get the reply address, and the app shows
 * the payments address, only once it has reached the studio. The entry is added only after the
 * email worker that receives these addresses is live, so no reply can reach an old worker.
 */
export declare const EMAIL_REPLY_RELEASE_ID = "email_reply_screenshots";
export declare const REPLY_ADDRESS_PREFIX = "reply-";
export declare const PAYMENTS_ADDRESS_PREFIX = "payments-";
/** A studio's private address for its invoicing service's copy of every receipt (receiptCopies.ts). */
export declare const RECEIPTS_ADDRESS_PREFIX = "receipts-";
/** 24 characters of base32 (a-z, 2-7): 120 random bits, can't be guessed. */
export declare const REPLY_TOKEN_PATTERN: RegExp;
/** A new reply token from the given random bytes (24 of them). */
export declare function replyTokenFromBytes(bytes: Uint8Array): string;
export declare function replyAddress(token: string, domain: string): string;
export declare function paymentsAddress(subdomain: string, domain: string): string;
export type InboundAddress = {
    kind: 'reply';
    token: string;
} | {
    kind: 'payments';
    subdomain: string;
} | {
    kind: 'receipts';
    token: string;
};
/** Pure: what an inbound address is for, or null when it is neither kind. */
export declare function parseInboundAddress(to: string | null | undefined): InboundAddress | null;
/**
 * Pictures smaller than this are logos and signature images, not screenshots of a payment.
 * A phone screenshot is far bigger.
 */
export declare const SCREENSHOT_MIN_BYTES: number;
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
export declare function pickScreenshot(files: readonly InboundFile[]): number;
export type { ProofImageType };
/** Pure: an email address made comparable (trimmed, lower case, "Name <a@b>" unwrapped). */
export declare function plainAddress(value: string | null | undefined): string;
/** Pure: true when `from` is one of the known addresses. */
export declare function isKnownSender(from: string | null | undefined, known: readonly (string | null | undefined)[]): boolean;
/**
 * Pure: which owed client a forwarded screenshot is most likely about: the only client whose
 * name appears in the email's subject or text. Null when none or more than one does, so the
 * studio picks. Names shorter than 3 letters are ignored.
 */
export declare function guessClientFromText<T extends {
    personId: string;
    personName: string;
}>(text: string | null | undefined, clients: readonly T[]): string | null;
//# sourceMappingURL=emailReplies.d.ts.map