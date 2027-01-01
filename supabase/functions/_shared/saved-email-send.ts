/**
 * Sends the saved emails the owner pressed Send on (Platform > Emails to studios, owner, 1 Jan 2027):
 * straight after the press from send-notification, and what is left every hour from run-idea-steps.
 *
 * claim_saved_email_send() gives the next one and marks it as sending before it goes, so it never goes
 * twice; it also asks again whether they still agree, and stops at the day's number. One that was
 * refused goes back to wait. If no answer came (it may have gone), or the address takes no email, it
 * is not sent again. Each one shows in HQ's own history of messages.
 */
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import { isAutoEmailRestDay } from "./email-dist/autoEmails.js";
import { type Language, languageOf } from "./email-dist/i18n/languages.js";
import { EMAIL_TEMPLATE_NAMES } from "./email-dist/i18n/email.js";
import { PLATFORM_HQ_SUBDOMAIN } from "./email-dist/platformPlan.js";
import { OPALSWIFT_CONTACT_EMAIL } from "./email-dist/poweredBy.js";
import { savedEmailAd, savedEmailIn, type SavedEmailWords } from "./email-dist/savedEmails.js";
import { studioDateAndHour } from "./email-dist/studioTime.js";
import { EmailBouncedError, EmailResultUnknownError, sendHtmlEmail } from "./email-client.ts";
import { loadMarketingFooterContext } from "./marketing.ts";
import { STUDIO_TIPS_FROM } from "./studio-tips.ts";
import { tenantBaseUrl } from "./tenant-url.ts";
import { signUnsubscribeToken, type UnsubscribeTokenPayload } from "./unsubscribe-token.ts";

const FIRST_HOUR = 8;
const LAST_HOUR = 20;
/** No new email is started after this long: the rest wait for the next hour. */
const RUN_MS = 60_000;
/** Refused this often, it is given up. */
const MOST_ATTEMPTS = 3;
/** So many refusals in a row mean the service refuses everything now, not one address. */
const STOP_AFTER_REFUSALS = 3;

export interface SavedEmailSendDeps {
  now?: () => Date;
  send?: typeof sendHtmlEmail;
  signToken?: (service: SupabaseClient, payload: UnsubscribeTokenPayload) => Promise<string>;
}

interface Claimed {
  id: string;
  email_id: string;
  address: string;
  lang: string;
  attempts: number;
  tenant_id: string;
  person_id: string | null;
  lead_id: string | null;
  words: SavedEmailWords;
}

/** Who it is from and where its stop link opens. Without them no email goes. */
async function footerContext(service: SupabaseClient, tenantId: string) {
  const footer = await loadMarketingFooterContext(service, tenantId);
  if (!footer.subdomain) throw new Error("sender details not read");
  return footer;
}

export async function runSavedEmailSends(service: SupabaseClient, deps: SavedEmailSendDeps = {}): Promise<{ sent: number; failed: number }> {
  const counts = { sent: 0, failed: 0 };
  const now = deps.now ?? (() => new Date());
  const { date, hour } = studioDateAndHour(now());
  if (isAutoEmailRestDay(date) || hour < FIRST_HOUR || hour > LAST_HOUR) return counts;

  const startedAt = now().getTime();
  let footer: Awaited<ReturnType<typeof loadMarketingFooterContext>> | null = null;
  let refusals = 0;
  while (now().getTime() - startedAt < RUN_MS && refusals < STOP_AFTER_REFUSALS) {
    const { data, error } = await service.rpc("claim_saved_email_send");
    if (error) throw new Error(`saved emails: next: ${error.message}`);
    const next = data as Claimed | null;
    if (!next) break;
    let result: { status: string; attempts?: number } = { status: "sent" };
    let fullForToday = false;
    try {
      footer ??= await footerContext(service, next.tenant_id);
      const email = savedEmailIn(next.words, languageOf(next.lang, "en"));
      if (!email) throw new Error("no words");
      const token = await (deps.signToken ?? signUnsubscribeToken)(service, {
        v: 1,
        tid: next.tenant_id,
        ...(next.person_id ? { pid: next.person_id } : { lid: next.lead_id as string }),
        ch: "email",
      });
      await (deps.send ?? sendHtmlEmail)({
        to: next.address,
        from: STUDIO_TIPS_FROM,
        replyTo: OPALSWIFT_CONTACT_EMAIL,
        ...savedEmailAd(email, footer, `${tenantBaseUrl(footer)}/unsubscribe/${token}`),
        language: email.lang,
        history: {
          client: service as never,
          tenantId: next.tenant_id,
          loggedAs: EMAIL_TEMPLATE_NAMES.ADMIN_ANNOUNCEMENT,
          personId: next.person_id,
          variables: { purpose: "marketing", saved_email_id: next.email_id },
        },
      });
      counts.sent += 1;
      refusals = 0;
    } catch (err) {
      counts.failed += 1;
      const why = err instanceof Error ? err.message.replace(/\S+@\S+/g, "[address]") : "unknown";
      console.error("saved emails: not sent", next.id, why);
      if (err instanceof EmailBouncedError) result = { status: "bounced" };
      else if (err instanceof EmailResultUnknownError) result = { status: "unknown" };
      else {
        refusals += 1;
        // 429: the service's own limit, nothing to do with this address, so it isn't counted against it.
        fullForToday = /HTTP 429/.test(why);
        result = fullForToday
          ? { status: "waiting", attempts: next.attempts - 1 }
          : { status: next.attempts >= MOST_ATTEMPTS ? "failed" : "waiting" };
      }
    }
    const { error: noteError } = await service.from("platform_saved_email_sends").update(result).eq("id", next.id);
    // It stays as sending, so it never goes twice.
    if (noteError) console.error("saved emails: outcome not saved", next.id, noteError.message);
    if (fullForToday) break;
  }
  return counts;
}

/** "Send me a test": the email as people get it, to the owner only. False when there is no such email. */
export async function sendSavedEmailTest(
  service: SupabaseClient,
  input: { emailId: string; lang: Language; to: string },
  send: typeof sendHtmlEmail = sendHtmlEmail,
): Promise<boolean> {
  const [{ data: saved, error }, { data: hq, error: hqError }] = await Promise.all([
    service.from("platform_saved_emails").select("words").eq("id", input.emailId).maybeSingle(),
    service.from("tenants").select("id").eq("subdomain", PLATFORM_HQ_SUBDOMAIN).maybeSingle(),
  ]);
  if (error || hqError) throw new Error((error ?? hqError)?.message);
  const email = saved && savedEmailIn(saved.words as SavedEmailWords, input.lang);
  if (!email || !hq) return false;
  const footer = await footerContext(service, hq.id as string);
  // A test has no real stop link: the one people get is personal.
  const ad = savedEmailAd(email, footer, `${tenantBaseUrl(footer)}/unsubscribe`);
  await send({ to: input.to, from: STUDIO_TIPS_FROM, replyTo: OPALSWIFT_CONTACT_EMAIL, ...ad, language: email.lang });
  return true;
}
