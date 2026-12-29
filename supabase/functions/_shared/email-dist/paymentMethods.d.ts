/**
 * The ways money reaches a studio outside its card provider. The app, the Edge Functions and
 * the emails all use these lists.
 */
/**
 * Recorded by hand with "Record a payment" or from an imported sheet. Bit / PayBox is one way.
 * PayPal (27 Dec 2026): offered where the studio has PayPal switched on (Settings › Online payments).
 * 'other' (29 Dec 2026): one of the studio's own ways (Zelle, Venmo …), recorded with the way's
 * name in payments.payment_method_name. Offered only for the studio's own ways that are on.
 */
export declare const MANUAL_PAYMENT_METHODS: readonly ["cash", "bank_transfer", "bit", "paypal", "other"];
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
/**
 * What "Record a payment" offers and sends: a built-in method, or one of the studio's own ways
 * as own:<id>. An own way goes to the server as method 'other' with own_way <id>; the server
 * reads its name from the studio's ways and keeps it on the payment (payment_method_name).
 */
export type RecordMethod = Exclude<ManualPaymentMethod, 'other'> | OwnWayMethod;
/** Pure: the request fields for a recorded method. */
export declare function recordMethodBody(method: RecordMethod): {
    method: ManualPaymentMethod;
    own_way?: string;
};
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
export type FixedPayDirectMethod = (typeof PAY_DIRECT_METHODS)[number];
/**
 * The studio's own ways (owner, 29 Dec 2026: "add other in payment options, eg zell, custom"):
 * a way it names itself (Zelle, Venmo, Wise …) with its own instructions. A client's choice of
 * one is kept as "own:<id>", the way's id in tenant_pay_ways.own_ways (the database check holds
 * the same pattern).
 */
export type OwnWayMethod = `own:${string}`;
export type PayDirectMethod = FixedPayDirectMethod | OwnWayMethod;
export declare const OWN_WAY_ID_PATTERN: RegExp;
export declare const OWN_WAYS_MAX = 5;
export declare const OWN_WAY_NAME_MAX = 40;
export declare function isOwnWayMethod(value: unknown): value is OwnWayMethod;
export declare function ownWayMethod(id: string): OwnWayMethod;
export declare function isPayDirectMethod(value: unknown): value is PayDirectMethod;
/** Bit, PayPal and bank transfer ask for a payment screenshot; cash and cheque just confirm. */
export declare const PROOF_METHODS: readonly FixedPayDirectMethod[];
/**
 * Pure: does this way ask for a payment screenshot? Bit, PayPal and bank transfer always do;
 * a studio's own way does when the studio ticked "Ask for a payment screenshot". The one rule
 * for every page, Edge Function and reminder.
 */
export declare function methodAsksForProof(method: PayDirectMethod | null | undefined, ways?: readonly PayDirectWay[] | null): boolean;
/** Pure: the name a studio gave its own way ("Zelle"), from the ways on offer; null for the others. */
export declare function ownWayName(method: PayDirectMethod | null | undefined, ways?: readonly PayDirectWay[] | null): string | null;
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
    /** Bit: the phone. PayPal: the PayPal.Me name. Bank: the transfer details. Cash / cheque / own way: instructions, or null. */
    details: string | null;
    /** A studio's own way only: the name it gave it ("Zelle"). */
    name?: string;
    /** A studio's own way only: ask the client for a payment screenshot. */
    proof?: boolean;
}
/** One of the studio's own ways, as kept in tenant_pay_ways.own_ways. */
export interface OwnPayWay {
    id: string;
    name: string;
    details: string | null;
    proof: boolean;
}
/** Pure: an own way's name as kept and shown ("Zelle"), else null. */
export declare function ownWayNameText(raw: unknown): string | null;
/**
 * Pure: the studio's own ways from the stored value, safe to show: at most OWN_WAYS_MAX, each
 * with a valid id and a name, ids unique. Anything else is left out.
 */
export declare function cleanOwnWays(raw: unknown): OwnPayWay[];
/** Pure: a new id for an own way, not used by the others ("w1", "w2" …). */
export declare function newOwnWayId(taken: readonly {
    id: string;
}[]): string;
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
export declare const PAY_WAYS_COLUMNS = "accepts_bit, bit_phone, accepts_paypal, paypal_me, accepts_bank, bank_details, accepts_cash, cash_instructions, accepts_cheque, cheque_instructions, accepts_own, own_ways";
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
    accepts_own?: unknown;
    own_ways?: unknown;
}
/** Pure: the ways clients see, from the studio's settings row; null when none is on. */
export declare function payDirectFromSettings(row: PayDirectSettingsRow | null | undefined): PayDirect | null;
/** Pure: does any way on offer ask for a payment screenshot (Bit, PayPal, bank transfer, an own way with the tick)? */
export declare function asksForProof(pay: PayDirect | null): boolean;
//# sourceMappingURL=paymentMethods.d.ts.map