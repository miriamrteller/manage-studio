import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import { signUnsubscribeToken } from "./unsubscribe-token.ts";
import { tenantBaseUrl } from "./tenant-url.ts";
import { marketingFooterText, withAdvertisementPrefix } from "./email-dist/autoEmails.js";
import { languageOf } from "./email-dist/i18n/languages.js";

export { withAdvertisementPrefix };

// --- Marketing (Communications Law §30A) -----------------------------------

// The "פרסומת" subject and the footer words are kept once in packages/shared/src/autoEmails.ts
// (also used by the studio's own automatic emails).

export interface MarketingFooterContext {
  subdomain: string;
  custom_domain: string | null;
  address: string | null;
  phone: string | null;
}

export async function loadMarketingFooterContext(
  service: SupabaseClient,
  tenantId: string,
): Promise<MarketingFooterContext> {
  const { data } = await service
    .from("tenants")
    .select("subdomain, custom_domain, legal_profile")
    .eq("id", tenantId)
    .single();
  const profile = (data?.legal_profile ?? {}) as Record<string, unknown>;
  const text = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
  return {
    subdomain: data?.subdomain as string,
    custom_domain: (data?.custom_domain as string | null | undefined) ?? null,
    address: text(profile.address),
    phone: text(profile.phone),
  };
}

/** Footer: who is sending, how to reach them, and a one-click unsubscribe link. */
export async function buildMarketingFooter(
  service: SupabaseClient,
  ctx: MarketingFooterContext,
  /** Who the stop link is for: a client (`personId`) or a lead (`leadId`). */
  input: { tenantId: string; language: string; studioName: string } & ({ personId: string } | { leadId: string }),
): Promise<string> {
  const token = await signUnsubscribeToken(service, {
    v: 1,
    tid: input.tenantId,
    ...("leadId" in input ? { lid: input.leadId } : { pid: input.personId }),
    ch: "email",
  });
  const url = `${tenantBaseUrl(ctx)}/unsubscribe/${token}`;
  const details = [input.studioName, ctx.address, ctx.phone].filter(Boolean).join(", ");
  return `\n\n—\n${marketingFooterText(languageOf(input.language), details, url)}`;
}
