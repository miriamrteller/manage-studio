import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import { sendHtmlEmail } from "../../email-client.ts";
import { languageOf } from "../../email-dist/i18n/languages.js";
import { tenantBaseUrlFor } from "../../tenant-url.ts";
import { OPALSWIFT_CONTACT_EMAIL } from "../../email-dist/poweredBy.js";
import { HELP_GUIDE_VERTICALS } from "../../help-guides.ts";
import { safeVertical } from "../../email-dist/config/tenant-presets.js";
import { type OwnerEvent, ownerSetupEmail, setupOfferEmail, type SetupOfferDeps, type SetupOfferRow } from "./platform-setup-offer.ts";

/** The set-up offer's emails: to the studio's admins (their language) and to OpalSwift. */

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] as string);

export async function sendSetupOfferEmails(service: SupabaseClient, row: SetupOfferRow): Promise<void> {
  const from = Deno.env.get("NOTIFICATION_FROM_EMAIL")?.trim();
  if (!from) throw new Error("NOTIFICATION_FROM_EMAIL is not set");
  // Replies reach a real inbox (support@ has no mail route yet, 23 Dec 2026).
  const replyTo = OPALSWIFT_CONTACT_EMAIL;
  const [{ data: tenant }, { data: admins }] = await Promise.all([
    service.from("tenants").select("name, language_default, skin").eq("id", row.tenant_id).single(),
    service.from("user_profiles").select("email, language").eq("tenant_id", row.tenant_id).contains("role", ["tenant_admin"]).eq("is_platform_support", false),
  ]);
  const studioUrl = (await tenantBaseUrlFor(service, row.tenant_id)).replace(/\/+$/, "");
  const pageUrl = `${studioUrl}/admin/settings/setup-offer`;
  // Written guides exist only for some kinds of business; the others are told what the Help page offers them.
  // The same kind of business the Help page uses (useTenant: safeVertical(skin)).
  const vertical = safeVertical((tenant as { skin?: string | null } | null)?.skin);
  const hasGuides = Object.values(HELP_GUIDE_VERTICALS).some((v) => v.includes(vertical));
  for (const admin of (admins ?? []) as Array<{ email: string | null; language: string | null }>) {
    if (!admin.email) continue;
    const message = setupOfferEmail({
      kind: row.kind,
      language: languageOf(admin.language ?? tenant?.language_default, "he"),
      studioName: (tenant?.name as string | undefined) ?? "",
      expiresAt: row.expires_at,
      refundAgorot: row.refund_agorot,
      chosenPart: row.chosen_part,
      pageUrl,
      helpUrl: `${studioUrl}/admin/help`,
      hasGuides,
    });
    await sendHtmlEmail({ to: admin.email, from, replyTo, subject: message.subject, html: message.html });
  }
}

export async function notifyOwnerSetup(service: SupabaseClient, event: OwnerEvent): Promise<void> {
  const from = Deno.env.get("NOTIFICATION_FROM_EMAIL")?.trim();
  const to = Deno.env.get("SUPPORT_EMAIL")?.trim() || "support@opalswift.com";
  if (!from) {
    console.error("set-up offer: NOTIFICATION_FROM_EMAIL is not set; owner email not sent");
    return;
  }
  const { data: tenant } = await service.from("tenants").select("name").eq("id", event.tenantId).maybeSingle();
  const message = ownerSetupEmail(event, (tenant?.name as string | undefined) ?? "");
  await sendHtmlEmail({ to, from, subject: message.subject, html: `<p>${esc(message.text)}</p>`, text: message.text });
}

/** The live dependencies: real emails, OpalSwift's Takbull keys. */
export function setupOfferDeps(service: SupabaseClient): SetupOfferDeps {
  return {
    sendOffer: (row) => sendSetupOfferEmails(service, row),
    notifyOwner: (event) => notifyOwnerSetup(service, event),
  };
}
