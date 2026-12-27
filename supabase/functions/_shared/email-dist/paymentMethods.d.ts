/**
 * The ways money reaches a studio outside its card provider. The app, the Edge Functions and
 * the emails all use these lists.
 */
/** Recorded by hand with "Record a payment" or from an imported sheet. Bit / PayBox is one way. */
export declare const MANUAL_PAYMENT_METHODS: readonly ["cash", "bank_transfer", "bit"];
export type ManualPaymentMethod = (typeof MANUAL_PAYMENT_METHODS)[number];
export declare function isManualPaymentMethod(value: string | null | undefined): value is ManualPaymentMethod;
/** Pure: an imported sheet's method text as one of ours, or null when it can't be told. */
export declare function manualPaymentMethodFromText(value: string | null | undefined): ManualPaymentMethod | null;
/** Ways a client pays the studio directly, switched on in Settings > Online payments. */
export declare const PAY_DIRECT_METHODS: readonly ["bit", "bank", "cash", "cheque"];
export type PayDirectMethod = (typeof PAY_DIRECT_METHODS)[number];
export declare function isPayDirectMethod(value: unknown): value is PayDirectMethod;
/** Bit and bank transfer ask for a payment screenshot; cash and cheque just confirm. */
export declare const PROOF_METHODS: readonly PayDirectMethod[];
export declare const PROOF_MAX_BYTES: number;
/**
 * Payment screenshots are shrunk in the browser before they are sent (owner, 24 Dec 2026:
 * "if a screenshot is too big just shrink it"). Only what is needed to fit, so the amount,
 * date and reference stay readable on any screenshot:
 * - the short side is kept up to 1600px (every phone screenshot keeps its full width; a 4K or
 *   5K computer screen comes down to 1600px tall, still sharp text);
 * - a long scrolling screenshot keeps its width until it passes 16 million pixels in all, the
 *   most a phone browser can redraw (MAX_DRAW_PIXELS in apps/web/src/lib/shrinkImage.ts), and
 *   only then is made narrower.
 */
export declare const PROOF_MAX_SHORT_SIDE = 1600;
/** A screenshot this small that already fits PROOF_MAX_SIDE is sent as it is. */
export declare const PROOF_KEEP_BELOW_BYTES = 1500000;
export declare const PROOF_IMAGE_TYPES: readonly ["image/png", "image/jpeg", "image/webp"];
export type ProofImageType = (typeof PROOF_IMAGE_TYPES)[number];
export declare function isProofImageType(type: string): type is ProofImageType;
export interface PayDirectWay {
    method: PayDirectMethod;
    /** Bit: the phone. Bank: the transfer details. Cash / cheque: instructions, or null. */
    details: string | null;
}
export declare const BIT_PHONE_MAX = 30;
/** Bank details and cash / cheque instructions, like the database check. */
export declare const PAY_DETAILS_MAX = 500;
export interface PayDirect {
    ways: PayDirectWay[];
}
/** Keeps only what a phone number may hold (digits, spaces, + - ( )), like the database check. */
export declare function bitPhoneInput(value: string): string;
/** Pure: a phone safe to show (digits, spaces, + - ( ) only), else null. */
export declare function cleanBitPhone(raw: unknown): string | null;
/** Pure: studio text as plain text: no control characters, at most 10 lines, capped length. */
export declare function cleanDetails(raw: unknown): string | null;
export interface PayDirectSettingsRow {
    accepts_bit?: unknown;
    bit_phone?: unknown;
    accepts_bank?: unknown;
    bank_details?: unknown;
    accepts_cash?: unknown;
    cash_instructions?: unknown;
    accepts_cheque?: unknown;
    cheque_instructions?: unknown;
}
/** Pure: the ways clients see, from the studio's settings row; null when none is on. */
export declare function payDirectFromSettings(row: PayDirectSettingsRow | null | undefined): PayDirect | null;
/** Pure: does any way on offer ask for a payment screenshot (Bit, bank transfer)? */
export declare function asksForProof(pay: PayDirect | null): boolean;
//# sourceMappingURL=paymentMethods.d.ts.map