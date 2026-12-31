/**
 * Emails an osek patur studio once a year when what it received reaches 70% of the yearly limit
 * (owner, 31 Dec 2026), every hour from run-idea-steps. The rule is in
 * packages/shared/src/osekPatur.ts, the same one Finance shows; who it goes to is the same person
 * as OpalSwift's other emails to studios (studio_email_facts).
 *
 * Written down as sent before it goes (platform_studio_email_sends, 'osek_patur_<year>'), so two
 * runs at once can't send it twice. Refused: the row is taken back and the next hour tries again.
 * No answer, or an address that takes no email: the row stays.
 */
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import { EmailBouncedError, EmailResultUnknownError, sendHtmlEmail } from "./email-client.ts";
import { isAutoEmailRestDay } from "./email-dist/autoEmails.js";
import { languageOf } from "./email-dist/i18n/languages.js";
import { osekPaturEmailDue, osekPaturEmailKey, osekPaturState, type OsekPaturState } from "./email-dist/osekPatur.js";
import { osekPaturEmail } from "./email-dist/osekPaturEmail.js";
import { OPALSWIFT_CONTACT_EMAIL } from "./email-dist/poweredBy.js";
import type { StudioEmailFacts } from "./email-dist/studioTips.js";
import { addStudioDays, studioDateAndHour } from "./email-dist/studioTime.js";
import { readAll } from "./read-all.ts";
import { STUDIO_TIPS_FROM } from "./studio-tips.ts";
import { tenantBaseUrl } from "./tenant-url.ts";
import { signUnsubscribeToken } from "./unsubscribe-token.ts";

/** Emails go between these hours, Israel time: never on Shabbat or a holiday, or the evening before. */
const FROM_HOUR = 9;
const UNTIL_HOUR = 21;
const UNTIL_HOUR_BEFORE_REST = 14;

/** Every row of a function's answer, a page at a time. A page that fails stops the run: half a list is not a list. */
const everyRow = <T>(service: SupabaseClient, fn: string) =>
  readAll<T>((from, to) => service.rpc(fn).order("tenant_id").range(from, to));

/** private.osek_patur_year(), as the database gives it. */
interface YearFacts {
  today: string;
  months: number[];
  elsewhere_minor: number;
}

export interface OsekPaturEmailDeps {
  now?: () => Date;
  send?: typeof sendHtmlEmail;
  stopToken?: (service: SupabaseClient, tenantId: string) => Promise<string>;
}

const signedStopToken = (service: SupabaseClient, tenantId: string) => signUnsubscribeToken(service, { v: 1, tid: tenantId, ch: "osek_patur" });

async function send(service: SupabaseClient, studio: StudioEmailFacts & { admin_email: string }, state: OsekPaturState, deps: OsekPaturEmailDeps) {
  const baseUrl = tenantBaseUrl(studio).replace(/\/+$/, "");
  const token = await (deps.stopToken ?? signedStopToken)(service, studio.tenant_id);
  const email = osekPaturEmail({
    state,
    lang: languageOf(studio.language, "he"),
    recipientName: studio.admin_name,
    baseUrl,
    stopUrl: `${baseUrl}/unsubscribe/${encodeURIComponent(token)}`,
  });
  await (deps.send ?? sendHtmlEmail)({ to: studio.admin_email, from: STUDIO_TIPS_FROM, replyTo: OPALSWIFT_CONTACT_EMAIL, ...email });
}

export async function runOsekPaturEmails(service: SupabaseClient, deps: OsekPaturEmailDeps = {}): Promise<{ sent: number; failed: number }> {
  const { date, hour } = studioDateAndHour(deps.now?.() ?? new Date());
  const until = isAutoEmailRestDay(addStudioDays(date, 1)) ? UNTIL_HOUR_BEFORE_REST : UNTIL_HOUR;
  if (hour < FROM_HOUR || hour >= until || isAutoEmailRestDay(date)) return { sent: 0, failed: 0 };

  const due = new Map<string, OsekPaturState>();
  for (const { tenant_id, facts } of await everyRow<{ tenant_id: string; facts: YearFacts }>(service, "osek_patur_email_facts")) {
    const state = osekPaturState({ today: facts.today, months: facts.months, elsewhereMinor: facts.elsewhere_minor });
    if (osekPaturEmailDue(state)) due.set(tenant_id, state);
  }
  if (due.size === 0) return { sent: 0, failed: 0 };

  let sent = 0;
  let failed = 0;
  for (const studio of await everyRow<StudioEmailFacts>(service, "studio_email_facts")) {
    const state = due.get(studio.tenant_id);
    if (!state || !studio.is_open || !studio.admin_email) continue;
    const row = { tenant_id: studio.tenant_id, tip: osekPaturEmailKey(state.year) };
    const { error: claimError } = await service.from("platform_studio_email_sends").insert(row);
    if (claimError) {
      // 23505: another run is sending it.
      if (claimError.code !== "23505") {
        console.error("osek patur emails: could not write down", studio.tenant_id, claimError.message);
        failed += 1;
      }
      continue;
    }
    let outcome: "sent" | "bounced" | "unknown" | null = "sent";
    try {
      await send(service, { ...studio, admin_email: studio.admin_email }, state, deps);
      sent += 1;
    } catch (err) {
      failed += 1;
      const why = err instanceof Error ? err.message.replace(/\S+@\S+/g, "[address]") : "unknown";
      console.error("osek patur emails: not sent", studio.tenant_id, why);
      outcome = err instanceof EmailBouncedError ? "bounced" : err instanceof EmailResultUnknownError ? "unknown" : null;
    }
    const { error } = outcome
      ? await service.from("platform_studio_email_sends").update({ outcome }).match(row)
      : await service.from("platform_studio_email_sends").delete().match(row);
    if (error) console.error("osek patur emails: how it ended was not saved", studio.tenant_id, error.message);
  }
  return { sent, failed };
}
