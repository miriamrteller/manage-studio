import { OPALSWIFT_BRAND } from '@/lib/theme/opalswiftBrand';
import { profileFromSkin, type PaymentFlow, type Skin, type StudioProfile, type WordChoices } from '@shared/index';
import { fieldHealthDeclarations } from '@shared/legal/field-defaults';
import { cardsWantedAtSignup, invoicingProviderForAnswer, parseInvoicingAnswer, type InvoicingAnswer } from '@shared/cardOnboarding';
import { languageOf, type Language } from '@shared/i18n/languages';

/** A skin id (verticals.id). The wizard lists the live skins; VERTICALS is the built-in fallback. */
export type StudioVertical = string;
export const VERTICALS: StudioVertical[] = ['dance-studio', 'photographer', 'beautician', 'generic'];

export interface StudioSetupForm {
  name: string;
  subdomain: string;
  languageDefault: Language;
  country: 'IL' | 'US';
  vertical: StudioVertical;
  /**
   * "I also want to take card payments": remembered, and opened later in Settings → Payments.
   * null = not chosen yet, so it follows the business number (cardsWantedAtSignup).
   */
  wantsCards: boolean | null;
  /** Optional; saved in the studio's legal profile. */
  businessNumber: string;
  /** "Already using invoicing software?" */
  invoicingAnswer: InvoicingAnswer;
  primaryColor: string;
  accentColor: string;
  ownerEmail: string;
  /** How clients pay and which areas the studio uses; pre-filled from the studio type, always editable. */
  paymentFlow: PaymentFlow;
  teachesClasses: boolean;
  familyAccounts: boolean;
  clientBooking: boolean;
  /** Clients sign a health declaration: prefilled from the field, under "Details we filled in for you". */
  healthDeclaration: boolean;
  /** Business address and phone (both optional); stored in the studio's legal profile. */
  businessAddress: string;
  businessPhone: string;
  /**
   * "Business email (clients see this)": the studio email (Reply-To, enquiry alerts), separate
   * from the login. null = not edited, so it follows the owner's email (and is not sent).
   */
  businessEmail: string | null;
  /** What the studio calls its work; missing = the field's own word. */
  words: WordChoices;
}

/**
 * Defaults: English and OpalSwift colours. Every studio starts with cash, cheque, Bit and bank
 * transfer (owner, 23 Dec 2026); nothing needs to be connected to finish setup.
 */
export const INITIAL_FORM: StudioSetupForm = {
  name: '',
  subdomain: '',
  languageDefault: 'en',
  country: 'IL',
  vertical: 'generic',
  wantsCards: null,
  businessNumber: '',
  invoicingAnswer: 'none',
  primaryColor: OPALSWIFT_BRAND.primary,
  accentColor: OPALSWIFT_BRAND.accent,
  ownerEmail: '',
  paymentFlow: 'both',
  teachesClasses: false,
  familyAccounts: false,
  clientBooking: false,
  healthDeclaration: false,
  businessAddress: '',
  businessPhone: '',
  businessEmail: null,
  words: {},
};

/**
 * What the studio type pre-fills for the business profile. Only a starting point: the wizard shows
 * every answer and the owner changes any of it (and again later in Settings, "Your business").
 */
export function profileDefaultsFor(vertical: StudioVertical, skin?: Pick<Skin, 'switches'> | null): StudioProfile {
  // The skin's default switches (Skins page) win; the built-in values below fill any gap.
  if (skin) return profileFromSkin(skin, builtInProfileDefaults(vertical));
  return builtInProfileDefaults(vertical);
}

function builtInProfileDefaults(vertical: StudioVertical): StudioProfile {
  switch (vertical) {
    case 'dance-studio':
      return { paymentFlow: 'recurring', teachesClasses: true, familyAccounts: true, clientBooking: false };
    case 'photographer':
      return { paymentFlow: 'project', teachesClasses: false, familyAccounts: false, clientBooking: true };
    case 'beautician':
      // Paid per visit, so "per project" matches the old "no monthly fees" answer; the owner can change it.
      return { paymentFlow: 'project', teachesClasses: false, familyAccounts: false, clientBooking: true };
    default:
      return { paymentFlow: 'both', teachesClasses: false, familyAccounts: false, clientBooking: false };
  }
}

/**
 * "Clients sign a health declaration" for a field: the skin's own default, else sport and
 * movement fields (dance, fitness and trainers, yoga and pilates, swimming, martial arts).
 */
export function healthDeclarationFor(
  vertical: StudioVertical,
  skin?: Pick<Skin, 'switches' | 'nameEn' | 'nameHe'> | null,
): boolean {
  return fieldHealthDeclarations({
    id: vertical,
    nameEn: skin?.nameEn,
    nameHe: skin?.nameHe,
    healthDeclaration: skin?.switches.healthDeclaration,
  });
}

/** Whether a studio charges monthly fees: it follows how clients pay. */
export function monthlyFeesForFlow(flow: PaymentFlow): boolean {
  return flow !== 'project';
}

/**
 * Every new studio gets the one plan (owner, 21 Dec 2026: ₪229 a month, everything included), so
 * the plan never follows the studio type (audit N9). What a studio sees comes from its ticks.
 */
export const NEW_STUDIO_PLAN = 'professional' as const;

function localeForCountry(country: 'IL' | 'US') {
  return country === 'US' ? { currency: 'USD', phoneRegion: 'US' } : { currency: 'ILS', phoneRegion: 'IL' };
}

/** The request the wizard sends for a filled-in form. */
export function toSetupRequest(form: StudioSetupForm) {
  return {
    name: form.name.trim(),
    subdomain: form.subdomain.trim().toLowerCase(),
    plan: NEW_STUDIO_PLAN,
    vertical: form.vertical,
    ownerEmail: form.ownerEmail.trim().toLowerCase(),
    languageDefault: form.languageDefault,
    country: form.country,
    ...localeForCountry(form.country),
    // Every new studio takes payments itself from day one; cards open later in Settings.
    paymentProvider: 'offline' as const,
    invoicingProvider: invoicingProviderForAnswer(parseInvoicingAnswer(form.invoicingAnswer)),
    payments: {
      cardsWanted: cardsWantedAtSignup(form),
      cardsDeclined: form.wantsCards === false,
      invoicingElsewhere: form.invoicingAnswer === 'other',
    },
    primaryColor: form.primaryColor,
    accentColor: form.accentColor,
    contact: {
      ...(form.businessAddress.trim() ? { address: form.businessAddress.trim() } : {}),
      ...(form.businessPhone.trim() ? { phone: form.businessPhone.trim() } : {}),
      ...(form.businessNumber.trim() ? { businessNumber: form.businessNumber.replace(/[\s-]/g, '') } : {}),
      ...(form.businessEmail?.trim() ? { email: form.businessEmail.trim().toLowerCase() } : {}),
    },
    profile: {
      paymentFlow: form.paymentFlow,
      teachesClasses: form.teachesClasses,
      familyAccounts: form.familyAccounts,
      clientBooking: form.clientBooking,
      healthDeclaration: form.healthDeclaration,
      ...(Object.keys(form.words).length > 0 ? { words: form.words } : {}),
    },
  };
}

/**
 * A web-address suggestion from the studio's name: lower-case Latin letters and
 * digits joined by hyphens. Empty when the name has no Latin letters (e.g. a
 * Hebrew name), so the admin types one.
 */
export function suggestSubdomain(name: string): string {
  return name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/g, '');
}

/** The studio's main language: the language the person is using now. */
export function defaultStudioLanguage(uiLanguage: string | null | undefined): StudioSetupForm['languageDefault'] {
  return languageOf(uiLanguage);
}
