import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import { sendHtmlEmail } from "../../email-client.ts";
import { tenantBaseUrlFor } from "../../tenant-url.ts";
import { OPALSWIFT_CONTACT_EMAIL } from "../../email-dist/poweredBy.js";
import { languageOf } from "../../email-dist/i18n/languages.js";
import { declineEmail, type DeclineEmail } from "./platform-billing-charge.ts";

/** Emails each admin of the studio, from OpalSwift, in their own language. */
export async function sendDeclineEmails(service: SupabaseClient, email: DeclineEmail): Promise<void> {
  const from = Deno.env.get("NOTIFICATION_FROM_EMAIL")?.trim();
  if (!from) {
    console.error("platform billing: NOTIFICATION_FROM_EMAIL is not set; decline email not sent");
    return;
  }
  // The email says "just reply": replies go to a person (hello@), not the support box.
  const replyTo = OPALSWIFT_CONTACT_EMAIL;
  const [{ data: tenant }, { data: admins }] = await Promise.all([
    service.from("tenants").select("name, language_default").eq("id", email.tenantId).single(),
    service.from("user_profiles").select("email, language").eq("tenant_id", email.tenantId).contains("role", ["tenant_admin"]).eq("is_platform_support", false),
  ]);
  const settingsUrl = `${(await tenantBaseUrlFor(service, email.tenantId)).replace(/\/+$/, "")}/admin/setup/payments`;
  for (const admin of (admins ?? []) as Array<{ email: string | null; language: string | null }>) {
    if (!admin.email) continue;
    const language = languageOf(admin.language ?? tenant?.language_default, "he");
    const message = declineEmail({
      language,
      studioName: (tenant?.name as string | undefined) ?? "",
      amountAgorot: email.amountAgorot,
      nextTryOn: email.nextTryOn,
      dueOn: email.dueOn,
      settingsUrl,
    });
    await sendHtmlEmail({ to: admin.email, from, replyTo, subject: message.subject, html: message.html });
  }
}
