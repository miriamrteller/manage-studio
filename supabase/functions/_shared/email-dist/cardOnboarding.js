/* @ts-self-types="./cardOnboarding.d.ts" */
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
export const CARD_PAYMENTS_STATES = ['wanted', 'waiting', 'on'];
export function parseCardPaymentsState(value) {
    return CARD_PAYMENTS_STATES.includes(value) ? value : null;
}
/**
 * Card payments are offered on the live website (owner, 29 Dec 2026: "takbul needs to be on").
 * The database's card_onboarding_live() says the same; a test keeps the two equal.
 */
export const CARD_ONBOARDING_LIVE = true;
/** Whether card onboarding shows here (dev website always, live once CARD_ONBOARDING_LIVE). */
export function cardOnboardingShown(devSite, live = CARD_ONBOARDING_LIVE) {
    return devSite || live;
}
/**
 * "Card account without a paid plan": the platform owner's tick for one studio (Platform →
 * Features). OpalSwift pays for each account, so only a studio on a paid plan, or one with this
 * tick, may open one (owner, 29 Dec 2026: "not for trials"). The rule itself is one database
 * function, card_account_open_for(), asked by the Edge Function that opens the account and by the
 * studio's own screens, so nobody can open one by calling the function directly.
 */
export const CARD_ACCOUNT_PICK_FEATURE = 'billing:takbull_testing';
/**
 * What one studio account costs OpalSwift, before VAT, in agorot, and what the studio pays per card
 * payment (Takbull's offer to OpalSwift, 21 Dec 2026, option A). Every screen that names a cost
 * takes it from here.
 */
export const CARD_ACCOUNT_COSTS = {
    openingAgorot: 10000,
    monthlyAgorot: 2000,
    savedCardsMonthlyAgorot: 1000,
    /** Percent of each card payment, plus VAT, paid by the studio to UPay. */
    studioFeePercent: 1.4,
};
/** The costs with VAT, in agorot: what the platform owner actually pays. */
export function cardAccountCostsWithVat(vatRatePercent) {
    const withVat = (agorot) => Math.round(agorot * (1 + vatRatePercent / 100));
    return {
        openingAgorot: withVat(CARD_ACCOUNT_COSTS.openingAgorot),
        monthlyAgorot: withVat(CARD_ACCOUNT_COSTS.monthlyAgorot),
        monthlyWithSavedCardsAgorot: withVat(CARD_ACCOUNT_COSTS.monthlyAgorot + CARD_ACCOUNT_COSTS.savedCardsMonthlyAgorot),
    };
}
/**
 * "Already using invoicing software?" at sign-up (owner, 29 Dec 2026): only software that works
 * with OpalSwift is named. 'none' = no software; 'other' = something that doesn't connect, so the
 * studio keeps making receipts there. Both leave OpalSwift's own receipts off.
 */
export const INVOICING_ANSWERS = ['none', 'ypay', 'takbull', 'other'];
export function parseInvoicingAnswer(value) {
    return INVOICING_ANSWERS.includes(value) ? value : 'none';
}
/** An Israeli business number (or company number): 8 or 9 digits, however it is spaced. */
export function isBusinessNumber(value) {
    return /^\d{8,9}$/.test((value ?? '').replace(/[\s-]/g, ''));
}
/**
 * Whether sign-up asks for card payments (owner, 30 Dec 2026: a studio with a business number
 * defaults to Takbull). Its own tick wins; untouched, a business number ticks it, unless it already
 * makes its receipts in other software. The database applies the same rule to a number typed later
 * (private.default_takbull_for_business_number).
 */
export function cardsWantedAtSignup(form) {
    return form.wantsCards ?? (isBusinessNumber(form.businessNumber) && form.invoicingAnswer === 'none');
}
/** The invoicing service saved for an answer (tenants.invoicing_provider). */
export function invoicingProviderForAnswer(answer) {
    return answer === 'other' ? 'none' : answer;
}
/**
 * UPay's contact details, from its official website (https://www.upay.co.il, read 23 Dec 2026).
 * Hours are in the i18n text (card_payments.upay_hours) so they read naturally in each language.
 */
export const UPAY_CONTACT = {
    source: 'https://www.upay.co.il',
    phone: '03-8008729',
    whatsapp: '055-9763169',
    /** The WhatsApp number in international form, for wa.me links. */
    whatsappInternational: '972559763169',
};
function messageBlock(details, w) {
    const lines = [w.greeting, w.ask];
    const add = (label, value) => {
        const v = (value ?? '').trim();
        if (v)
            lines.push(`${label}: ${v}`);
    };
    add(w.businessName, details.businessName);
    add(w.businessNumber, details.businessNumber);
    add(w.phone, details.phone);
    add(w.email, details.email);
    lines.push(w.thanks);
    return lines.join('\n');
}
/**
 * The ready-written WhatsApp message asking UPay where the application stands: Hebrew first,
 * English underneath. A missing detail leaves its line out. The owner's ID number and bank
 * details are never part of it (OpalSwift doesn't keep them, and they don't belong in a chat).
 */
export function upayStatusMessage(details, he, en) {
    return `${messageBlock(details, he)}\n\n${messageBlock(details, en)}`;
}
/** wa.me link to UPay's WhatsApp with the message filled in (the studio can edit it before sending). */
export function upayWhatsAppUrl(message) {
    return `https://wa.me/${UPAY_CONTACT.whatsappInternational}?text=${encodeURIComponent(message)}`;
}
