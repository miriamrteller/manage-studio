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
 * False until Takbull confirms what each studio account with card clearing costs OpalSwift and
 * that account opening is switched on for OpalSwift's account (asked 23 Dec 2026). Until then
 * the card onboarding shows on the dev website only. Flip it in the launch change, together with
 * the release entry `card_onboarding`.
 */
export declare const CARD_ONBOARDING_LIVE = false;
/** Whether card onboarding shows here (dev website always, live only once confirmed). */
/**
 * Before CARD_ONBOARDING_LIVE, a card account can only be opened for a studio the platform owner
 * switched this test feature on for (Platform → Features; only the platform owner can). The
 * Edge Function checks it, so nobody can open an account on the live site by calling it directly.
 */
export declare const CARD_ACCOUNT_TEST_FEATURE = "billing:takbull_testing";
/** Whether a studio may open its card account now. */
export declare function cardAccountOpeningAllowed(testFeatureOn: boolean, live?: boolean): boolean;
export declare function cardOnboardingShown(devSite: boolean, live?: boolean): boolean;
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