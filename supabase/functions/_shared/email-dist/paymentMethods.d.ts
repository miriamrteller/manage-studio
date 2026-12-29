/**
 * The ways money reaches a studio outside its card provider. The app, the Edge Functions and
 * the emails all use these lists.
 */
/**
 * Recorded by hand with "Record a payment" or from an imported sheet. Bit / PayBox is one way.
 * PayPal (27 Dec 2026): offered where the studio has PayPal switched on (Settings › Online payments).
 */
export declare const MANUAL_PAYMENT_METHODS: readonly ["cash", "bank_transfer", "bit", "paypal"];
export type ManualPaymentMethod = (typeof MANUAL_PAYMENT_METHODS)[number];
/**
 * Every value payments.payment_method may hold, the same list as the database check
 * (payments_payment_method_check). Everything that reads a stored payment uses this list.
 */
export declare const PAYMENT_METHODS: readonly ["card", "cash", "bank_transfer", "bit", "paypal", "other"];
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];
export declare function isPaymentMethod(value: unknown): value is PaymentMethod;
export declare function isManualPaymentMethod(value: string | null | undefined): value is ManualPaymentMethod;
/** Pure: an imported sheet's method text as one of ours, or null when it can't be told. */
export declare function manualPaymentMethodFromText(value: string | null | undefined): ManualPaymentMethod | null;
/** The PayPal reference a studio may add when it records a PayPal payment, like the database check. */
export declare const PAYER_REFERENCE_MAX = 100;
/**
 * Pure: the reference to keep with a recorded payment (payments.payer_reference): one line of
 * plain text, at most PAYER_REFERENCE_MAX. Only a PayPal payment has one; anything else, null.
 */
export declare function payerReferenceFor(method: unknown, raw: unknown): string | null;
/**
 * Ways a client pays the studio directly, switched on in Settings > Online payments.
 * PayPal (owner yes, 24 Dec 2026): the studio's own PayPal.Me link, opened with the amount.
 */
export declare const PAY_DIRECT_METHODS: readonly ["bit", "paypal", "bank", "cash", "cheque"];
export type PayDirectMethod = (typeof PAY_DIRECT_METHODS)[number];
export declare function isPayDirectMethod(value: unknown): value is PayDirectMethod;
/** Bit, PayPal and bank transfer ask for a payment screenshot; cash and cheque just confirm. */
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
    /** Bit: the phone. PayPal: the PayPal.Me name. Bank: the transfer details. Cash / cheque: instructions, or null. */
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
export declare const PAYPAL_ME_MAX = 64;
/**
 * Pure: the PayPal.Me name from what the studio pasted ("paypal.me/name", a full https link,
 * or the name alone), else null. Letters, digits, dot, dash and underscore only, so it is safe
 * in a link. The database holds the name alone (tenant_pay_ways.paypal_me).
 */
export declare function payPalMeName(raw: unknown): string | null;
/** Pure: "paypal.me/name", as the studio and the client read it. */
export declare function payPalMeText(name: string): string;
/**
 * Pure: the client's PayPal.Me link with the amount and currency at the end, as PayPal's help
 * page shows (paypal.me/name/25AUD: https://www.paypal.com/paypalme/pages/faqs). No amount:
 * the plain link, and the client types the amount in PayPal.
 */
export declare function payPalMeUrl(name: string, amountMinor?: number | null, currency?: string | null): string;
/** Pure: studio text as plain text: no control characters, at most 10 lines, capped length. */
export declare function cleanDetails(raw: unknown): string | null;
/** The tenant_pay_ways columns the app and the Edge Functions read, in one place. */
export declare const PAY_WAYS_COLUMNS = "accepts_bit, bit_phone, accepts_paypal, paypal_me, accepts_bank, bank_details, accepts_cash, cash_instructions, accepts_cheque, cheque_instructions";
export interface PayDirectSettingsRow {
    accepts_bit?: unknown;
    bit_phone?: unknown;
    accepts_paypal?: unknown;
    paypal_me?: unknown;
    accepts_bank?: unknown;
    bank_details?: unknown;
    accepts_cash?: unknown;
    cash_instructions?: unknown;
    accepts_cheque?: unknown;
    cheque_instructions?: unknown;
}
/** Pure: the ways clients see, from the studio's settings row; null when none is on. */
export declare function payDirectFromSettings(row: PayDirectSettingsRow | null | undefined): PayDirect | null;
/** Pure: does any way on offer ask for a payment screenshot (Bit, PayPal, bank transfer)? */
export declare function asksForProof(pay: PayDirect | null): boolean;
//# sourceMappingURL=paymentMethods.d.ts.map