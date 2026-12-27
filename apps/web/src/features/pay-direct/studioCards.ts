import type { StudioCardFacts } from '@shared/providerPairing';

/**
 * The studio's facts for cardPaymentOffered (packages/shared/src/providerPairing.ts), from the
 * tenant config the site already loaded: its payment provider and its "Card (online)" switch
 * (Settings > Online payments, tenants.takes_cards).
 */
export function studioCardFactsOf(
  tenant: { payment_provider?: string | null; takes_cards?: boolean | null } | null | undefined,
): StudioCardFacts {
  return { paymentProvider: tenant?.payment_provider ?? null, takesCards: tenant?.takes_cards !== false };
}
