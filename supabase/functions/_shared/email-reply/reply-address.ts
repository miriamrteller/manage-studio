/**
 * The private Reply-To of an email that asks for money (owner, 24 Dec 2026).
 *
 * One address per payment (a /pay request or an enrolment waiting for payment), reused by
 * every email about it: reply-<token>@<platform domain>. A reply reaches the email worker,
 * which passes it on to the studio's inbox and saves the screenshot on that payment
 * (client-pay-direct, action "email_reply"). Rules: packages/shared/src/emailReplies.ts.
 *
 * Never blocks a send: if the address can't be made, the studio's own Reply-To is used.
 * Only once the feature has reached the studio (release list, "Get new features early").
 */
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import { getEnv } from "../edge-runtime/env.ts";
import { EMAIL_REPLY_RELEASE_ID, replyAddress, replyTokenFromBytes } from "../email-dist/emailReplies.js";
import { ALWAYS_EARLY_SUBDOMAINS, isReleaseIdFor } from "../email-dist/releases.js";
import { studioDate } from "../email-dist/studioTime.js";

export type ReplySubject = { payment_request_id: string } | { engagement_id: string };

function platformDomain(): string | null {
  const domain = getEnv("PLATFORM_EMAIL_DOMAIN")?.trim().replace(/^@/, "").toLowerCase();
  return domain || null;
}

/** The Reply-To for an email about this payment; `fallback` (the studio's inbox) on any failure. */
export async function paymentReplyTo(
  service: SupabaseClient,
  tenantId: string,
  subject: ReplySubject | null | undefined,
  fallback: string,
): Promise<string> {
  const domain = platformDomain();
  if (!subject || !domain) return fallback;
  try {
    const [column, value] = Object.entries(subject)[0] as [string, string];
    if (!value) return fallback;
    const { data: tenant } = await service
      .from("tenants").select("subdomain, early_features").eq("id", tenantId).maybeSingle();
    const early = tenant?.early_features === true ||
      ALWAYS_EARLY_SUBDOMAINS.has(String(tenant?.subdomain ?? "").toLowerCase());
    if (!tenant || !isReleaseIdFor(EMAIL_REPLY_RELEASE_ID, studioDate(), early)) return fallback;
    const { data: existing } = await service
      .from("email_reply_addresses")
      .select("token")
      .eq("tenant_id", tenantId)
      .eq(column, value)
      .maybeSingle();
    if (existing?.token) return replyAddress(existing.token as string, domain);

    const token = replyTokenFromBytes(crypto.getRandomValues(new Uint8Array(24)));
    const { error } = await service
      .from("email_reply_addresses")
      .insert({ token, tenant_id: tenantId, ...subject });
    if (!error) return replyAddress(token, domain);
    // Two sends at once: the other one's row won.
    const { data: again } = await service
      .from("email_reply_addresses")
      .select("token")
      .eq("tenant_id", tenantId)
      .eq(column, value)
      .maybeSingle();
    return again?.token ? replyAddress(again.token as string, domain) : fallback;
  } catch (e) {
    console.error("[email-reply] reply address failed", String(e));
    return fallback;
  }
}
