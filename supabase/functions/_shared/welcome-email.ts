/**
 * The welcome email for the first studios from one sign-up link (owner, 1 Jan 2027), every hour from
 * run-idea-steps. Which link, how many places, the free time and the words are the owner's data
 * (platform_welcome_offer, platform_saved_emails); with none, or switched off, nothing happens.
 *
 * give_welcome_spots() gives the places and the free time. The email is written down before it goes
 * (platform_studio_email_sends, one row per studio and email), as the how-to emails are
 * (studio-tips.ts): never twice, and one that was refused is tried again the next hour.
 */
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import { isAutoEmailRestDay } from "./email-dist/autoEmails.js";
import { languageOf } from "./email-dist/i18n/languages.js";
import { OPALSWIFT_CONTACT_EMAIL } from "./email-dist/poweredBy.js";
import { savedEmailIn, savedEmailPage, type SavedEmailWords } from "./email-dist/savedEmails.js";
import type { StudioEmailFacts } from "./email-dist/studioTips.js";
import { studioDateAndHour } from "./email-dist/studioTime.js";
import { EmailBouncedError, EmailResultUnknownError, sendHtmlEmail } from "./email-client.ts";
import { STUDIO_TIPS_FROM } from "./studio-tips.ts";

/** Its name in platform_studio_email_sends. */
export const WELCOME_EMAIL = "welcome";
const FIRST_HOUR = 8;
const LAST_HOUR = 20;

export interface WelcomeEmailDeps {
  now?: () => Date;
  send?: typeof sendHtmlEmail;
}

export async function runWelcomeEmails(service: SupabaseClient, deps: WelcomeEmailDeps = {}): Promise<{ given: number; sent: number; failed: number }> {
  const counts = { given: 0, sent: 0, failed: 0 };
  const { data: offer, error: offerError } = await service
    .from("platform_welcome_offer").select("email_id").eq("enabled", true).maybeSingle();
  if (offerError) throw new Error(`welcome email: offer: ${offerError.message}`);
  if (!offer) return counts;

  // The place and the free time never wait for the hour the email may go.
  const { data: given, error: giveError } = await service.rpc("give_welcome_spots");
  if (giveError) throw new Error(`welcome email: places: ${giveError.message}`);
  counts.given = Number(given) || 0;

  const { date, hour } = studioDateAndHour(deps.now?.() ?? new Date());
  if (isAutoEmailRestDay(date) || hour < FIRST_HOUR || hour > LAST_HOUR) return counts;

  const [emailRes, spotsRes, factsRes] = await Promise.all([
    service.from("platform_saved_emails").select("words").eq("id", offer.email_id).single(),
    // ok(no-limit): as many rows as the owner gave places
    service.from("platform_welcome_spots").select("tenant_id"),
    service.rpc("studio_email_facts"),
  ]);
  const readError = emailRes.error ?? spotsRes.error ?? factsRes.error;
  if (readError) throw new Error(`welcome email: ${readError.message}`);
  const words = emailRes.data?.words as SavedEmailWords;
  const spots = new Set(((spotsRes.data ?? []) as Array<{ tenant_id: string }>).map((s) => s.tenant_id));

  for (const studio of (factsRes.data ?? []) as StudioEmailFacts[]) {
    if (!spots.has(studio.tenant_id) || studio.sent[WELCOME_EMAIL] || !studio.admin_email) continue;
    const email = savedEmailIn(words, languageOf(studio.language, "he"));
    if (!email) throw new Error("welcome email: no words");
    const row = { tenant_id: studio.tenant_id, tip: WELCOME_EMAIL };
    const { error: claimError } = await service.from("platform_studio_email_sends").insert(row);
    if (claimError) {
      // 23505: another run is sending it.
      if (claimError.code !== "23505") {
        console.error("welcome email: could not write down", studio.tenant_id, claimError.message);
        counts.failed += 1;
      }
      continue;
    }
    let outcome: "sent" | "bounced" | "unknown" | null = "sent";
    try {
      await (deps.send ?? sendHtmlEmail)({
        to: studio.admin_email, from: STUDIO_TIPS_FROM, replyTo: OPALSWIFT_CONTACT_EMAIL,
        subject: email.subject, html: savedEmailPage(email), language: email.lang,
      });
      counts.sent += 1;
    } catch (err) {
      counts.failed += 1;
      console.error("welcome email: not sent", studio.tenant_id, err instanceof Error ? err.message.replace(/\S+@\S+/g, "[address]") : "unknown");
      outcome = err instanceof EmailBouncedError ? "bounced" : err instanceof EmailResultUnknownError ? "unknown" : null;
    }
    const sends = service.from("platform_studio_email_sends");
    const { error: noteError } = await (outcome ? sends.update({ outcome }) : sends.delete())
      .eq("tenant_id", studio.tenant_id).eq("tip", WELCOME_EMAIL);
    if (noteError) console.error("welcome email: outcome not saved", studio.tenant_id, noteError.message);
  }
  return counts;
}
