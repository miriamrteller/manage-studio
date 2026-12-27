import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import { cardPaymentOffered, type CardPlace, type StudioCardFacts } from "../email-dist/providerPairing.js";

/**
 * The server side of cardPaymentOffered (packages/shared/src/providerPairing.ts): reads the
 * facts it needs and gives the one answer. Every Edge Function that shows or makes a card
 * payment asks here (or passes the tenant row it already read to cardPaymentOffered), never
 * the provider or a switch on its own.
 */

/** The columns cardPaymentOffered needs from tenants. */
export const STUDIO_CARD_COLUMNS = "payment_provider, takes_cards";

/** Pure: a tenants row (with STUDIO_CARD_COLUMNS) as the rule's facts. */
export function studioCardFacts(row: { payment_provider?: unknown; takes_cards?: unknown } | null | undefined): StudioCardFacts {
  return {
    paymentProvider: (row?.payment_provider as string | null | undefined) ?? null,
    takesCards: row?.takes_cards === false ? false : true,
  };
}

async function studioFacts(service: SupabaseClient, tenantId: string): Promise<StudioCardFacts> {
  const { data } = await service.from("tenants").select(STUDIO_CARD_COLUMNS).eq("id", tenantId).maybeSingle();
  return studioCardFacts(data as Record<string, unknown> | null);
}

async function photoShopCardsOn(service: SupabaseClient, tenantId: string): Promise<boolean> {
  const { data } = await service
    .from("tenant_photo_shop_settings")
    .select("card_payments")
    .eq("tenant_id", tenantId)
    .maybeSingle();
  return (data as { card_payments?: boolean } | null)?.card_payments === true;
}

/** Anywhere but the photo shop (checkout, the shop): the studio's switch and provider. */
export async function studioTakesCards(
  service: SupabaseClient,
  tenantId: string,
  place: Exclude<CardPlace, { kind: "photo_shop" }> = { kind: "request" },
): Promise<boolean> {
  return cardPaymentOffered(await studioFacts(service, tenantId), place);
}

/** The studio's photo shop: the studio takes cards and the photo shop has card on. */
export async function photoShopTakesCards(service: SupabaseClient, tenantId: string): Promise<boolean> {
  const [studio, shopCardsOn] = await Promise.all([studioFacts(service, tenantId), photoShopCardsOn(service, tenantId)]);
  return cardPaymentOffered(studio, { kind: "photo_shop", shopCardsOn });
}

/**
 * A payment request (/pay/:token). One that pays a photo-shop order follows the photo shop's
 * card setting too. tenantRow: pass the tenants row (STUDIO_CARD_COLUMNS) when already read.
 */
export async function requestTakesCards(
  service: SupabaseClient,
  request: { id: string; tenant_id: string },
  tenantRow?: { payment_provider?: unknown; takes_cards?: unknown } | null,
): Promise<boolean> {
  const [studio, { data: photoOrder }] = await Promise.all([
    tenantRow !== undefined ? Promise.resolve(studioCardFacts(tenantRow)) : studioFacts(service, request.tenant_id),
    service.from("job_photo_orders").select("id").eq("job_payment_request_id", request.id).limit(1).maybeSingle(),
  ]);
  if (!photoOrder) return cardPaymentOffered(studio, { kind: "request" });
  return cardPaymentOffered(studio, { kind: "photo_shop", shopCardsOn: await photoShopCardsOn(service, request.tenant_id) });
}
