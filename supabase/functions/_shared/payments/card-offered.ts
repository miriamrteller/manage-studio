import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import { cardPaymentOffered } from "../email-dist/providerPairing.js";

/**
 * The server side of cardPaymentOffered (packages/shared/src/providerPairing.ts): reads the
 * facts it needs and gives the one answer. Every Edge Function that shows or makes a card
 * payment asks here, never the provider or the photo shop switch on its own.
 */

async function studioProvider(service: SupabaseClient, tenantId: string): Promise<string | null> {
  const { data } = await service.from("tenants").select("payment_provider").eq("id", tenantId).maybeSingle();
  return (data?.payment_provider as string | null | undefined) ?? null;
}

async function photoShopCardsOn(service: SupabaseClient, tenantId: string): Promise<boolean> {
  const { data } = await service
    .from("tenant_photo_shop_settings")
    .select("card_payments")
    .eq("tenant_id", tenantId)
    .maybeSingle();
  return (data as { card_payments?: boolean } | null)?.card_payments === true;
}

/** The studio's photo shop: card only when its provider takes it and the photo shop has card on. */
export async function photoShopTakesCards(service: SupabaseClient, tenantId: string): Promise<boolean> {
  const [provider, shopCardsOn] = await Promise.all([studioProvider(service, tenantId), photoShopCardsOn(service, tenantId)]);
  return cardPaymentOffered(provider, { kind: "photo_shop", shopCardsOn });
}

/**
 * A payment request (/pay/:token). One that pays a photo-shop order follows the photo shop's
 * card switch too. paymentProvider: pass it when already read, to save a query.
 */
export async function requestTakesCards(
  service: SupabaseClient,
  request: { id: string; tenant_id: string },
  paymentProvider?: string | null,
): Promise<boolean> {
  const [provider, { data: photoOrder }] = await Promise.all([
    paymentProvider !== undefined ? Promise.resolve(paymentProvider) : studioProvider(service, request.tenant_id),
    service.from("job_photo_orders").select("id").eq("job_payment_request_id", request.id).limit(1).maybeSingle(),
  ]);
  if (!photoOrder) return cardPaymentOffered(provider, { kind: "request" });
  return cardPaymentOffered(provider, { kind: "photo_shop", shopCardsOn: await photoShopCardsOn(service, request.tenant_id) });
}
