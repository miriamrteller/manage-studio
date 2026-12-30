/**
 * Card payments in onboarding (owner, 23 Dec 2026): the one place for its facts and gates.
 *
 * A new studio can take cash, cheque, Bit and bank transfer from day one. Ticking "I also want
 * to take card payments" opens the studio's own receipts account (Takbull CreateAccount) with
 * card clearing, which passes the studio's details on to UPay. Card payments reach clients only
 * after the studio says UPay approved it.
 *
 * The studio's progress is tenants.card_payments_state:
 * - null: not asked for.
 * - 'wanted': ticked at sign-up (or "Add card payments" in Settings); details not sent yet.
 * - 'waiting': the account is open and UPay is finishing it. Receipts already work.
 * - 'on': the studio said UPay approved it; clients can pay by card.
 */
export type CardPaymentsState = 'wanted' | 'waiting' | 'on';
export declare const CARD_PAYMENTS_STATES: readonly CardPaymentsState[];
export declare function parseCardPaymentsState(value: unknown): CardPaymentsState | null;
/**
 * Card payments are offered on the live website (owner, 29 Dec 2026: "takbul needs to be on").
 * The database's card_onboarding_live() says the same; a test keeps the two equal.
 */
export declare const CARD_ONBOARDING_LIVE = true;
/** Whether card onboarding shows here (dev website always, live once CARD_ONBOARDING_LIVE). */
export declare function cardOnboardingShown(devSite: boolean, live?: boolean): boolean;
/**
 * "Card account without a paid plan": the platform owner's tick for one studio (Platform →
 * Features). OpalSwift pays for each account, so only a studio on a paid plan, or one with this
 * tick, may open one (owner, 29 Dec 2026: "not for trials"). The rule itself is one database
 * function, card_account_open_for(), asked by the Edge Function that opens the account and by the
 * studio's own screens, so nobody can open one by calling the function directly.
 */
export declare const CARD_ACCOUNT_PICK_FEATURE = "billing:takbull_testing";
/**
 * What one studio account costs OpalSwift, before VAT, in agorot, and what the studio pays per card
 * payment (Takbull's offer to OpalSwift, 21 Dec 2026, option A). Every screen that names a cost
 * takes it from here.
 */
export declare const CARD_ACCOUNT_COSTS: {
    readonly openingAgorot: 10000;
    readonly monthlyAgorot: 2000;
    readonly savedCardsMonthlyAgorot: 1000;
    /** Percent of each card payment, plus VAT, paid by the studio to UPay. */
    readonly studioFeePercent: 1.4;
};
/** The costs with VAT, in agorot: what the platform owner actually pays. */
export declare function cardAccountCostsWithVat(vatRatePercent: number): {
    openingAgorot: number;
    monthlyAgorot: number;
    monthlyWithSavedCardsAgorot: number;
};
/**
 * "Already using invoicing software?" at sign-up (owner, 29 Dec 2026): only software that works
 * with OpalSwift is named. 'none' = no software; 'other' = something that doesn't connect, so the
 * studio keeps making receipts there. Both leave OpalSwift's own receipts off.
 */
export declare const INVOICING_ANSWERS: readonly ["none", "ypay", "takbull", "other"];
export type InvoicingAnswer = (typeof INVOICING_ANSWERS)[number];
export declare function parseInvoicingAnswer(value: unknown): InvoicingAnswer;
/** An Israeli business number (or company number): 8 or 9 digits, however it is spaced. */
export declare function isBusinessNumber(value: string | null | undefined): boolean;
/**
 * Whether sign-up asks for card payments (owner, 30 Dec 2026: a studio with a business number
 * defaults to Takbull). Its own tick wins; untouched, a business number ticks it, unless it already
 * makes its receipts in other software. The database applies the same rule to a number typed later
 * (private.default_takbull_for_business_number).
 */
export declare function cardsWantedAtSignup(form: {
    wantsCards: boolean | null;
    businessNumber: string;
    invoicingAnswer: InvoicingAnswer;
}): boolean;
/** The invoicing service saved for an answer (tenants.invoicing_provider). */
export declare function invoicingProviderForAnswer(answer: InvoicingAnswer): 'none' | 'ypay' | 'takbull';
/**
 * UPay's contact details, from its official website (https://www.upay.co.il, read 23 Dec 2026).
 * Hours are in the i18n text (card_payments.upay_hours) so they read naturally in each language.
 */
export declare const UPAY_CONTACT: {
    readonly source: "https://www.upay.co.il";
    readonly phone: "03-8008729";
    readonly whatsapp: "055-9763169";
    /** The WhatsApp number in international form, for wa.me links. */
    readonly whatsappInternational: "972559763169";
};
/** What the studio's WhatsApp message to UPay may say about it: only what helps UPay find the application. */
export interface UpayMessageDetails {
    businessName?: string | null;
    businessNumber?: string | null;
    phone?: string | null;
    email?: string | null;
}
/** The words of the message, in one language. */
export interface UpayMessageWords {
    greeting: string;
    ask: string;
    businessName: string;
    businessNumber: string;
    phone: string;
    email: string;
    thanks: string;
}
/**
 * The ready-written WhatsApp message asking UPay where the application stands: Hebrew first,
 * English underneath. A missing detail leaves its line out. The owner's ID number and bank
 * details are never part of it (OpalSwift doesn't keep them, and they don't belong in a chat).
 */
export declare function upayStatusMessage(details: UpayMessageDetails, he: UpayMessageWords, en: UpayMessageWords): string;
/** wa.me link to UPay's WhatsApp with the message filled in (the studio can edit it before sending). */
export declare function upayWhatsAppUrl(message: string): string;
//# sourceMappingURL=cardOnboarding.d.ts.map