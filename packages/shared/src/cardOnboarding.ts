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

export const CARD_PAYMENTS_STATES: readonly CardPaymentsState[] = ['wanted', 'waiting', 'on'];

export function parseCardPaymentsState(value: unknown): CardPaymentsState | null {
  return (CARD_PAYMENTS_STATES as readonly unknown[]).includes(value) ? (value as CardPaymentsState) : null;
}

/**
 * False until Takbull confirms what each studio account with card clearing costs OpalSwift and
 * that account opening is switched on for OpalSwift's account (asked 23 Dec 2026). Until then
 * the card onboarding shows on the dev website only. Flip it in the launch change, together with
 * the release entry `card_onboarding`.
 */
export const CARD_ONBOARDING_LIVE = false;

/** Whether card onboarding shows here (dev website always, live only once confirmed). */
/**
 * Before CARD_ONBOARDING_LIVE, a card account can only be opened for a studio the platform owner
 * switched this test feature on for (Platform → Features; only the platform owner can). The
 * Edge Function checks it, so nobody can open an account on the live site by calling it directly.
 */
export const CARD_ACCOUNT_TEST_FEATURE = 'billing:takbull_testing';

/** Whether a studio may open its card account now. */
export function cardAccountOpeningAllowed(testFeatureOn: boolean, live: boolean = CARD_ONBOARDING_LIVE): boolean {
  return live || testFeatureOn;
}

export function cardOnboardingShown(devSite: boolean, live: boolean = CARD_ONBOARDING_LIVE): boolean {
  return devSite || live;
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
} as const;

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

function messageBlock(details: UpayMessageDetails, w: UpayMessageWords): string {
  const lines = [w.greeting, w.ask];
  const add = (label: string, value: string | null | undefined) => {
    const v = (value ?? '').trim();
    if (v) lines.push(`${label}: ${v}`);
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
export function upayStatusMessage(details: UpayMessageDetails, he: UpayMessageWords, en: UpayMessageWords): string {
  return `${messageBlock(details, he)}\n\n${messageBlock(details, en)}`;
}

/** wa.me link to UPay's WhatsApp with the message filled in (the studio can edit it before sending). */
export function upayWhatsAppUrl(message: string): string {
  return `https://wa.me/${UPAY_CONTACT.whatsappInternational}?text=${encodeURIComponent(message)}`;
}
