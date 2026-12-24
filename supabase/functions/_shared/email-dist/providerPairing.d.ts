/**
 * Which invoicing (tax document) services can work with which payment providers
 * (payments audit P1 #5), and which providers can do what.
 *
 *  - grow / icount / invoice4u issue the document together with their OWN card charge and
 *    have no standalone document API, so they only pair with the same payment provider.
 *  - ypay issues the document with its own card charge, and standalone documents for cash /
 *    bank transfer, but refuses other providers' card payments: ypay or offline payments.
 *  - green_invoice issues standalone documents for any payment.
 *  - takbull issues the document with its own card charge, and standalone documents for money
 *    recorded by hand: takbull or offline payments. Not offered yet (hidden until Takbull is
 *    launched), so it is not in PAIRABLE_INVOICING_PROVIDERS.
 *  - none: no documents through OpalSwift; pairs with anything.
 *  - yesh and tranzila invoicing are not built yet, so they are never offered.
 */
export declare const PAIRABLE_INVOICING_PROVIDERS: readonly ["grow", "icount", "invoice4u", "ypay", "green_invoice", "none"];
/**
 * Owner decision 2026-11-10 (docs/plans/PAYMENT-OPTIONS-DECISION.md): the only payment choices
 * are the studio's own YPay, pay at the studio, and later Takbull. These are hidden from every
 * choice (the code stays until Takbull is live). A studio already on one still sees it.
 */
export declare const HIDDEN_PAYMENT_PROVIDERS: readonly ["grow", "invoice4u"];
export declare const HIDDEN_INVOICING_PROVIDERS: readonly ["grow", "invoice4u", "green_invoice"];
export declare function isHiddenInvoicingProvider(slug: string | null | undefined): boolean;
/** Invoicing services that exist in the data model but are not finished: never offered. */
export declare const UNFINISHED_INVOICING_PROVIDERS: readonly ["yesh", "tranzila"];
/**
 * Payment providers that are not finished (payments audit P2 #9, #10): Tranzila reads every
 * success as a failure, and iCount cannot confirm a payment outside mock mode. Not offered to
 * new studios or as a new choice; a studio that already uses one keeps it.
 */
export declare const UNFINISHED_PAYMENT_PROVIDERS: readonly ["icount", "tranzila"];
export declare function isUnfinishedPaymentProvider(slug: string | null | undefined): boolean;
export declare function invoicingPairsWithPayment(paymentProvider: string, invoicingProvider: string): boolean;
/** The invoicing services that may be chosen with this payment provider, in display order. */
export declare function invoicingOptionsFor(paymentProvider: string): string[];
/**
 * Payment providers whose callback settles a photographer's job payment request (deposit /
 * balance link): YPay, Grow since the notice handler settles job requests (payments audit
 * P2 #11), and Takbull (takbull-ipn settles them). Others take the money but never mark the request paid, so they are not offered.
 * `mock` is the dev/CI stand-in.
 */
export declare const JOB_ONLINE_PAYMENT_PROVIDERS: readonly ["ypay", "grow", "takbull", "mock"];
export declare function jobOnlinePaymentSupported(paymentProvider: string | null | undefined): boolean;
/**
 * Where a client is asked to pay: a payment request (/pay link: deposit, balance, booking), a
 * checkout (classes, bookings), the shop, or a photo-shop order, which also follows the photo
 * shop's own card setting (tenant_photo_shop_settings.card_payments).
 */
export type CardPlace = {
    kind: 'request';
} | {
    kind: 'checkout';
} | {
    kind: 'shop';
} | {
    kind: 'photo_shop';
    shopCardsOn: boolean | null | undefined;
};
/** The studio has a card account to switch on or off: any payment provider but paying at the studio. */
export declare function studioHasCardAccount(paymentProvider: string | null | undefined): boolean;
/** What the studio has: its payment provider and its "Card (online)" switch (tenants.takes_cards). */
export interface StudioCardFacts {
    paymentProvider: string | null | undefined;
    /** Settings > Online payments > "Card (online)". Absent (not read): on, as before the switch. */
    takesCards?: boolean | null;
}
/**
 * The one answer to "can this studio take a card here?". Every screen that offers card and the
 * server that makes the charge use it, so card is never offered where the studio has it off
 * (24 Dec 2026: a photo order offered "Pay by card instead" with card off in the photo shop).
 *  - the studio's "Card (online)" switch is on (one switch for the whole studio, owner 24 Dec);
 *  - its provider settles the payment online (JOB_ONLINE_PAYMENT_PROVIDERS);
 *  - in the photo shop, the photo shop's own card setting is on too (it only counts while the
 *    studio switch is on, so the two can never disagree).
 * No: the client pays the studio directly (Bit, bank transfer, cash, cheque), never a dead end.
 */
export declare function cardPaymentOffered(studio: StudioCardFacts, place?: CardPlace): boolean;
/**
 * The studio has no way at all to be paid that a client can act on: card is off (or not set
 * up) and none of Bit, bank transfer, cash or cheque is on. Clients then only see "Please pay
 * the studio directly", so the studio is asked, politely, to add one (owner yes, 24 Dec 2026).
 */
export declare function studioHasNoWayToBePaid(studio: StudioCardFacts, payDirectWaysOn: number): boolean;
/**
 * Rule for changing the payment provider (owner decisions), enforced by the tenants trigger
 * (…_block_payment_provider_switch.sql, loosened by …_provider_switch_until_first_payment.sql):
 *  - before the studio's first real payment it may move freely between the providers in
 *    SWITCH_FREE_PAYMENT_PROVIDERS, in any direction;
 *  - after it, only from paying at the studio with no tax documents ('offline' + 'none') to one
 *    of SWITCH_TARGET_PAYMENT_PROVIDERS, with no invoicing or that provider's own. Anything else
 *    is made by OpalSwift support.
 */
export declare const SWITCH_TARGET_PAYMENT_PROVIDERS: readonly ["grow", "ypay", "invoice4u"];
export declare const SWITCH_FREE_PAYMENT_PROVIDERS: readonly ["offline", "grow", "ypay", "invoice4u"];
export declare function paymentProviderSwitchAllowed(from: {
    payment: string | null | undefined;
    invoicing: string | null | undefined;
}, to: {
    payment: string;
    invoicing?: string | null;
}, 
/** Whether the studio has taken a real payment yet; unknown counts as yes. */
hasPayment?: boolean | undefined): boolean;
/**
 * True when the studio may still choose its payment provider itself: before its first real
 * payment (from one of the offered providers), or while it pays at the studio with no documents.
 * `hasPayment` unknown (still loading) counts as yes.
 */
export declare function canChoosePaymentProvider(tenant: {
    payment_provider?: string | null;
    invoicing_provider?: string | null;
} | null | undefined, hasPayment?: boolean | undefined): boolean;
/**
 * Providers a studio with monthly fees can use (owner decision): Grow and Takbull charge a saved
 * card each month and pay at the studio records them by hand. YPay and Invoice4U cannot, so a studio on
 * either cannot create a monthly class (backstop trigger on offerings).
 */
export declare const MONTHLY_FEE_PAYMENT_PROVIDERS: readonly ["grow", "takbull", "offline", "mock"];
export declare function monthlyFeesSupported(paymentProvider: string | null | undefined): boolean;
/**
 * Monthly fees on Takbull wait for a sandbox charge to confirm ChargeToken's paid answer
 * (orderStatus 3, see providers/takbull.ts). Owner rule: nothing claims a feature until it is
 * finished. Until then the class form and the card link show them on the dev site only.
 * Set to true once the sandbox charge has confirmed it.
 */
export declare const TAKBULL_MONTHLY_FEES_CONFIRMED = false;
/** The class form offers monthly fees (see TAKBULL_MONTHLY_FEES_CONFIRMED). */
export declare function monthlyFeesShown(paymentProvider: string | null | undefined, devSite: boolean): boolean;
/** The database refuses a monthly class for a YPay / Invoice4U studio with this message. */
export declare function isMonthlyFeesNeedGrowError(error: unknown): boolean;
/** The database refuses a switch with this message (tenants_guard_payment_provider_switch). */
export declare const PROVIDER_SWITCH_BLOCKED_ERROR = "payment_provider_switch_blocked";
export declare function isProviderSwitchBlockedError(error: unknown): boolean;
/**
 * Payment providers that can save a card on an active monthly enrolment through a card link,
 * so later months are charged to it (payments B b). Grow and Takbull: YPay has no saved cards,
 * and Invoice4U cannot charge a saved card yet.
 */
export declare const CARD_LINK_PAYMENT_PROVIDERS: readonly ["grow", "takbull"];
export declare function cardLinkSupported(paymentProvider: string | null | undefined): boolean;
/** The "Send card link" button shows (see TAKBULL_MONTHLY_FEES_CONFIRMED). */
export declare function cardLinkShown(paymentProvider: string | null | undefined, devSite: boolean): boolean;
//# sourceMappingURL=providerPairing.d.ts.map