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
export const PAIRABLE_INVOICING_PROVIDERS = [
  'grow',
  'icount',
  'invoice4u',
  'ypay',
  'green_invoice',
  'none',
] as const;

/**
 * Owner decision 2026-11-10 (docs/plans/PAYMENT-OPTIONS-DECISION.md): the only payment choices
 * are the studio's own YPay, pay at the studio, and later Takbull. These are hidden from every
 * choice (the code stays until Takbull is live). A studio already on one still sees it.
 */
export const HIDDEN_PAYMENT_PROVIDERS = ['grow', 'invoice4u'] as const;
export const HIDDEN_INVOICING_PROVIDERS = ['grow', 'invoice4u', 'green_invoice'] as const;

export function isHiddenInvoicingProvider(slug: string | null | undefined): boolean {
  return (HIDDEN_INVOICING_PROVIDERS as readonly string[]).includes(slug ?? '');
}

/** Invoicing services that exist in the data model but are not finished: never offered. */
export const UNFINISHED_INVOICING_PROVIDERS = ['yesh', 'tranzila'] as const;

/**
 * Payment providers that are not finished (payments audit P2 #9, #10): Tranzila reads every
 * success as a failure, and iCount cannot confirm a payment outside mock mode. Not offered to
 * new studios or as a new choice; a studio that already uses one keeps it.
 */
export const UNFINISHED_PAYMENT_PROVIDERS = ['icount', 'tranzila'] as const;

export function isUnfinishedPaymentProvider(slug: string | null | undefined): boolean {
  return (UNFINISHED_PAYMENT_PROVIDERS as readonly string[]).includes(slug ?? '');
}

const BUNDLED_ONLY = new Set(['grow', 'icount', 'invoice4u']);

export function invoicingPairsWithPayment(paymentProvider: string, invoicingProvider: string): boolean {
  if ((UNFINISHED_INVOICING_PROVIDERS as readonly string[]).includes(invoicingProvider)) return false;
  if (invoicingProvider === 'none' || invoicingProvider === 'green_invoice') return true;
  if (BUNDLED_ONLY.has(invoicingProvider)) return invoicingProvider === paymentProvider;
  if (invoicingProvider === 'ypay') return paymentProvider === 'ypay' || paymentProvider === 'offline';
  if (invoicingProvider === 'takbull') return paymentProvider === 'takbull' || paymentProvider === 'offline';
  return false;
}

/** The invoicing services that may be chosen with this payment provider, in display order. */
export function invoicingOptionsFor(paymentProvider: string): string[] {
  return PAIRABLE_INVOICING_PROVIDERS.filter((slug) => invoicingPairsWithPayment(paymentProvider, slug));
}

/**
 * Payment providers whose callback settles a photographer's job payment request (deposit /
 * balance link): YPay, Grow since the notice handler settles job requests (payments audit
 * P2 #11), and Takbull (takbull-ipn settles them). Others take the money but never mark the request paid, so they are not offered.
 * `mock` is the dev/CI stand-in.
 */
export const JOB_ONLINE_PAYMENT_PROVIDERS = ['ypay', 'grow', 'takbull', 'mock'] as const;

export function jobOnlinePaymentSupported(paymentProvider: string | null | undefined): boolean {
  return (JOB_ONLINE_PAYMENT_PROVIDERS as readonly string[]).includes(paymentProvider ?? '');
}

/**
 * Where a client is asked to pay: a payment request (/pay link: deposit, balance, booking), a
 * checkout (classes, bookings), the shop, or a photo-shop order, which also follows the photo
 * shop's own card setting (tenant_photo_shop_settings.card_payments).
 */
export type CardPlace =
  | { kind: 'request' }
  | { kind: 'checkout' }
  | { kind: 'shop' }
  | { kind: 'photo_shop'; shopCardsOn: boolean | null | undefined };

/** The studio has a card account to switch on or off: any payment provider but paying at the studio. */
export function studioHasCardAccount(paymentProvider: string | null | undefined): boolean {
  return !!paymentProvider && paymentProvider !== 'offline';
}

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
export function cardPaymentOffered(studio: StudioCardFacts, place: CardPlace = { kind: 'request' }): boolean {
  if (studio.takesCards === false) return false;
  // Class and booking checkout charge through the studio's provider (any but paying at the
  // studio); pay links, the shop and photo orders need one that settles a request online.
  const providerTakesCards =
    place.kind === 'checkout'
      ? studioHasCardAccount(studio.paymentProvider)
      : jobOnlinePaymentSupported(studio.paymentProvider);
  if (!providerTakesCards) return false;
  if (place.kind === 'photo_shop') return place.shopCardsOn === true;
  return true;
}

/**
 * The studio has no way at all to be paid that a client can act on: card is off (or not set
 * up) and none of Bit, bank transfer, cash or cheque is on. Clients then only see "Please pay
 * the studio directly", so the studio is asked, politely, to add one (owner yes, 24 Dec 2026).
 */
export function studioHasNoWayToBePaid(studio: StudioCardFacts, payDirectWaysOn: number): boolean {
  return !cardPaymentOffered(studio) && payDirectWaysOn === 0;
}

/**
 * Rule for changing the payment provider (owner decisions), enforced by the tenants trigger
 * (…_block_payment_provider_switch.sql, loosened by …_provider_switch_until_first_payment.sql):
 *  - before the studio's first real payment it may move freely between the providers in
 *    SWITCH_FREE_PAYMENT_PROVIDERS, in any direction;
 *  - after it, only from paying at the studio with no tax documents ('offline' + 'none') to one
 *    of SWITCH_TARGET_PAYMENT_PROVIDERS, with no invoicing or that provider's own. Anything else
 *    is made by OpalSwift support.
 */
export const SWITCH_TARGET_PAYMENT_PROVIDERS = ['grow', 'ypay', 'invoice4u'] as const;
export const SWITCH_FREE_PAYMENT_PROVIDERS = ['offline', 'grow', 'ypay', 'invoice4u'] as const;

export function paymentProviderSwitchAllowed(
  from: { payment: string | null | undefined; invoicing: string | null | undefined },
  to: { payment: string; invoicing?: string | null },
  /** Whether the studio has taken a real payment yet; unknown counts as yes. */
  hasPayment: boolean | undefined = true,
): boolean {
  if (to.payment === from.payment) return true;
  if (hasPayment === false && (SWITCH_FREE_PAYMENT_PROVIDERS as readonly string[]).includes(to.payment)) {
    return true;
  }
  return (
    from.payment === 'offline' &&
    (from.invoicing ?? 'none') === 'none' &&
    (SWITCH_TARGET_PAYMENT_PROVIDERS as readonly string[]).includes(to.payment) &&
    ['none', to.payment].includes(to.invoicing ?? 'none')
  );
}

/**
 * True when the studio may still choose its payment provider itself: before its first real
 * payment (from one of the offered providers), or while it pays at the studio with no documents.
 * `hasPayment` unknown (still loading) counts as yes.
 */
export function canChoosePaymentProvider(
  tenant: { payment_provider?: string | null; invoicing_provider?: string | null } | null | undefined,
  hasPayment: boolean | undefined = true,
): boolean {
  if (
    hasPayment === false &&
    (SWITCH_FREE_PAYMENT_PROVIDERS as readonly string[]).includes(tenant?.payment_provider ?? '')
  ) {
    return true;
  }
  return tenant?.payment_provider === 'offline' && (tenant?.invoicing_provider ?? 'none') === 'none';
}

/**
 * Providers a studio with monthly fees can use (owner decision): Grow and Takbull charge a saved
 * card each month and pay at the studio records them by hand. YPay and Invoice4U cannot, so a studio on
 * either cannot create a monthly class (backstop trigger on offerings).
 */
export const MONTHLY_FEE_PAYMENT_PROVIDERS = ['grow', 'takbull', 'offline', 'mock'] as const;

export function monthlyFeesSupported(paymentProvider: string | null | undefined): boolean {
  return (MONTHLY_FEE_PAYMENT_PROVIDERS as readonly string[]).includes(paymentProvider ?? '');
}

/**
 * Monthly fees on Takbull wait for a sandbox charge to confirm ChargeToken's paid answer
 * (orderStatus 3, see providers/takbull.ts). Owner rule: nothing claims a feature until it is
 * finished. Until then the class form and the card link show them on the dev site only.
 * Set to true once the sandbox charge has confirmed it.
 */
export const TAKBULL_MONTHLY_FEES_CONFIRMED = false;

function heldBack(paymentProvider: string | null | undefined, devSite: boolean): boolean {
  return paymentProvider === 'takbull' && !TAKBULL_MONTHLY_FEES_CONFIRMED && !devSite;
}

/** The class form offers monthly fees (see TAKBULL_MONTHLY_FEES_CONFIRMED). */
export function monthlyFeesShown(paymentProvider: string | null | undefined, devSite: boolean): boolean {
  return monthlyFeesSupported(paymentProvider) && !heldBack(paymentProvider, devSite);
}

/** The database refuses a monthly class for a YPay / Invoice4U studio with this message. */
export function isMonthlyFeesNeedGrowError(error: unknown): boolean {
  const message = error && typeof error === 'object' && 'message' in error ? String(error.message) : '';
  return message.includes('monthly_fees_need_grow');
}

/** The database refuses a switch with this message (tenants_guard_payment_provider_switch). */
export const PROVIDER_SWITCH_BLOCKED_ERROR = 'payment_provider_switch_blocked';

export function isProviderSwitchBlockedError(error: unknown): boolean {
  const message = error && typeof error === 'object' && 'message' in error ? String(error.message) : '';
  return message.includes(PROVIDER_SWITCH_BLOCKED_ERROR);
}

/**
 * Payment providers that can save a card on an active monthly enrolment through a card link,
 * so later months are charged to it (payments B b). Grow and Takbull: YPay has no saved cards,
 * and Invoice4U cannot charge a saved card yet.
 */
export const CARD_LINK_PAYMENT_PROVIDERS = ['grow', 'takbull'] as const;

export function cardLinkSupported(paymentProvider: string | null | undefined): boolean {
  return (CARD_LINK_PAYMENT_PROVIDERS as readonly string[]).includes(paymentProvider ?? '');
}

/** The "Send card link" button shows (see TAKBULL_MONTHLY_FEES_CONFIRMED). */
export function cardLinkShown(paymentProvider: string | null | undefined, devSite: boolean): boolean {
  return cardLinkSupported(paymentProvider) && !heldBack(paymentProvider, devSite);
}
