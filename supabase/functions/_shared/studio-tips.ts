/**
 * Sends OpalSwift's how-to emails to its studios (owner, 29 Dec 2026), every hour from
 * run-idea-steps. Who gets which email and when is studioEmailState() in
 * packages/shared/src/studioTips.ts; Platform > Emails to studios shows the same answer.
 *
 * An email is written down as sent before it goes (platform_studio_email_sends, one row per studio
 * and email), so two runs at once can't send it twice. If the email was refused the row is taken
 * back and the next hour tries again. If no answer came (it may have gone), or the address takes no
 * email, the row stays.
 */
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import { EmailBouncedError, EmailResultUnknownError, sendHtmlEmail } from "./email-client.ts";
import { languageOf, type Language } from "./email-dist/i18n/languages.js";
import { OPALSWIFT_CONTACT_EMAIL } from "./email-dist/poweredBy.js";
import {
  STUDIO_TIPS,
  type StudioEmailFacts,
  studioEmailSettings,
  studioEmailState,
  type StudioTip,
  studioTipEmail,
} from "./email-dist/studioTips.js";
import { tenantBaseUrl } from "./tenant-url.ts";
import { signUnsubscribeToken } from "./unsubscribe-token.ts";

export const STUDIO_TIPS_FROM = `OpalSwift <${OPALSWIFT_CONTACT_EMAIL}>`;

export interface StudioTipsDeps {
  now?: () => Date;
  send?: typeof sendHtmlEmail;
  stopToken?: (service: SupabaseClient, tenantId: string) => Promise<string>;
}

const signedStopToken = (service: SupabaseClient, tenantId: string) =>
  signUnsubscribeToken(service, { v: 1, tid: tenantId, ch: "studio_tips" });

/** Emails one tip to one address, with the links of the studio it is about. */
export async function sendStudioTip(
  service: SupabaseClient,
  input: { tip: StudioTip; to: string; name: string | null; lang: Language; studio: Pick<StudioEmailFacts, "tenant_id" | "subdomain" | "custom_domain"> },
  deps: StudioTipsDeps = {},
): Promise<void> {
  const baseUrl = tenantBaseUrl(input.studio).replace(/\/+$/, "");
  const token = await (deps.stopToken ?? signedStopToken)(service, input.studio.tenant_id);
  const email = studioTipEmail({
    tip: input.tip,
    lang: input.lang,
    recipientName: input.name,
    baseUrl,
    stopUrl: `${baseUrl}/unsubscribe/${encodeURIComponent(token)}`,
  });
  await (deps.send ?? sendHtmlEmail)({ to: input.to, from: STUDIO_TIPS_FROM, replyTo: OPALSWIFT_CONTACT_EMAIL, ...email });
}

/** How it ended, for the owner's page. Not saved: the page says it isn't sure the email arrived. */
async function noteOutcome(service: SupabaseClient, row: { tenant_id: string; tip: StudioTip }, outcome: "sent" | "bounced" | "unknown") {
  const { error } = await service.from("platform_studio_email_sends").update({ outcome }).match(row);
  if (error) console.error("studio emails: outcome not saved", row.tenant_id, error.message);
}

export async function runStudioTips(service: SupabaseClient, deps: StudioTipsDeps = {}): Promise<{ sent: number; failed: number }> {
  const now = deps.now?.() ?? new Date();
  const [settingsRes, factsRes] = await Promise.all([
    // ok(no-limit): one row for each kind of email, and there are only a few
    service.from("platform_studio_emails").select("tip, enabled, send_days, send_hour"),
    service.rpc("studio_email_facts"),
  ]);
  if (settingsRes.error) throw new Error(`studio emails: settings: ${settingsRes.error.message}`);
  if (factsRes.error) throw new Error(`studio emails: studios: ${factsRes.error.message}`);
  const settings = studioEmailSettings(settingsRes.data ?? []);
  const studios = (factsRes.data ?? []) as StudioEmailFacts[];

  let sent = 0;
  let failed = 0;
  for (const tip of STUDIO_TIPS) {
    for (const studio of studios) {
      if (studioEmailState(tip, settings[tip], studio, now).state !== "due" || !studio.admin_email) continue;
      const row = { tenant_id: studio.tenant_id, tip };
      const { error: claimError } = await service.from("platform_studio_email_sends").insert(row);
      if (claimError) {
        // 23505: another run has just sent it.
        if (claimError.code !== "23505") {
          console.error("studio emails: could not write down", studio.tenant_id, claimError.message);
          failed += 1;
        }
        continue;
      }
      try {
        await sendStudioTip(service, {
          tip,
          to: studio.admin_email,
          name: studio.admin_name,
          lang: languageOf(studio.language, "he"),
          studio,
        }, deps);
        sent += 1;
        await noteOutcome(service, row, "sent");
      } catch (err) {
        failed += 1;
        const why = err instanceof Error ? err.message.replace(/\S+@\S+/g, "[address]") : "unknown";
        console.error("studio emails: not sent", studio.tenant_id, why);
        if (err instanceof EmailResultUnknownError || err instanceof EmailBouncedError) {
          await noteOutcome(service, row, err instanceof EmailBouncedError ? "bounced" : "unknown");
          continue;
        }
        const { error: undoError } = await service.from("platform_studio_email_sends").delete().match(row);
        if (undoError) console.error("studio emails: could not take back", studio.tenant_id, undoError.message);
      }
    }
  }
  return { sent, failed };
}
