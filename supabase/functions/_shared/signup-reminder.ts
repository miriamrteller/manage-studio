import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import { isAutoEmailRestDay, withAdvertisementPrefix } from "./email-dist/autoEmails.js";
import { leadsWhoAgreedToNews } from "./crm-contract/lead-marketing-consent.ts";
import { sendHtmlEmail } from "./email-client.ts";
import { formatCalendarDay, formatCurrency, localeFor } from "./email-dist/format.js";
import { copyIn } from "./email-dist/i18n/copy.js";
import { directionOf, type Language, languageOf } from "./email-dist/i18n/languages.js";
import {
  addDaysToDay,
  joiningPriceOn,
  PLAN_PRICE_AGOROT,
  PLAN_YEARLY_PER_MONTH_AGOROT,
  PLATFORM_HQ_SUBDOMAIN,
} from "./email-dist/platformPlan.js";
import { founderLeadStep, NEWS_CONSENT_PARAM, signupLeadStep } from "./email-dist/signupLead.js";
import { studioDate } from "./email-dist/studioTime.js";
import { trialLeadIds } from "./platform-hq-leads.ts";
import { readAllFor } from "./read-all.ts";
import { appRootDomain, tenantBaseUrl } from "./tenant-url.ts";
import { signUnsubscribeToken } from "./unsubscribe-token.ts";

/**
 * The one reminder to someone who left an email beside "Try it free" and hasn't opened a studio
 * (owner, 29 Dec 2026). It is an advertisement (Communications Law §30A), so it goes only to
 * people who ticked, says "פרסומת" first in the subject, and carries who sends it, how to reach
 * them and a stop link. Once per lead, the day after they ticked (or the first working day
 * after Shabbat or a holiday), with the daily run-platform-billing job.
 * [[LAWYER: confirm]] docs/legal/AWAITING-LAWYER-REVIEW.md L4.
 */
export const SIGNUP_REMINDER_TEMPLATE = "platform_signup_reminder";
/** Someone who ticked late in the evening hears the day after next, not the next morning. */
const MIN_HOURS = 12;
/** Longest wait: the holidays and Shabbat in between, and a daily run or two that didn't happen. */
const MAX_DAYS = 8;
/** One run sends at most this many, so a flood of typed-in addresses never becomes a flood of emails. */
export const REMINDERS_PER_RUN = 100;
/** No new email is started after this long: the rest wait for the next day's run. */
const RUN_MS = 60_000;

const reminderKey = (email: string) => `signup-reminder:${email}`;

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] as string);

export interface SignupReminderInput {
  language: Language;
  /** The Israel day it goes out, for the price and "yesterday". */
  today: string;
  /** The Israel day they ticked. */
  tickedOn: string;
  continueUrl: string;
  stopUrl: string;
  /** Who sends it: name, address and how to write back. */
  sender: { name: string; address: string | null; email: string };
}

/** Pure: the email, in the language they used on the website. */
export function signupReminderEmail(input: SignupReminderInput): { subject: string; html: string } {
  const lang = input.language;
  const t = copyIn(lang);
  const money = (agorot: number) => formatCurrency(agorot, "ILS", lang);
  const joining = joiningPriceOn(input.today);
  const normal = money(PLAN_PRICE_AGOROT.month);
  const price = joining
    ? t("platform.signup_reminder.price_joining", {
      day: formatCalendarDay(joining.lastDay, localeFor(lang), { month: "long", year: undefined }),
      price: money(joining.monthlyAgorot),
      normal,
    })
    : t("platform.signup_reminder.price", {
      perMonth: money(PLAN_YEARLY_PER_MONTH_AGOROT),
      year: money(PLAN_PRICE_AGOROT.year),
      normal,
    });
  const started = t(`platform.signup_reminder.${input.tickedOn === addDaysToDay(input.today, -1) ? "started_yesterday" : "started"}`);
  const dir = directionOf(lang);
  const who = [input.sender.name, input.sender.address].filter(Boolean).join(", ");
  const html = `<!doctype html><html lang="${lang}" dir="${dir}"><body style="margin:0;font-family:Arial,sans-serif;font-size:16px;line-height:1.5;color:#1f2937">`
    + `<div style="height:4px;background:#4A58E8;background:linear-gradient(90deg,#21D1C2,#5B6CFF 50%,#9333D6)"></div>`
    + `<div style="max-width:520px;margin:0 auto;padding:24px">`
    + `<p style="margin:0 0 16px;font-weight:bold;color:#4A58E8">OpalSwift</p>`
    + `<h1 style="margin:0 0 12px;font-size:24px;line-height:1.25">${esc(t("platform.signup_reminder.title"))}</h1>`
    + `<p>${esc(started)}</p><p>${esc(price)}</p>`
    + `<p style="margin:20px 0"><a href="${esc(input.continueUrl)}" style="display:inline-block;padding:11px 22px;background:#4A58E8;color:#ffffff;text-decoration:none;border-radius:999px">${esc(t("platform.signup_reminder.button"))}</a></p>`
    + `<p style="margin-top:28px;border-top:1px solid #e5e7eb;padding-top:12px;font-size:13px;color:#4b5563">${esc(t("platform.signup_reminder.why"))}<br>`
    + `${esc(who)} · <a href="mailto:${esc(input.sender.email)}" style="color:#4b5563">${esc(input.sender.email)}</a><br>`
    + `<a href="${esc(input.stopUrl)}" style="color:#4b5563">${esc(t("platform.signup_reminder.stop"))}</a></p>`
    + `</div></body></html>`;
  return { subject: withAdvertisementPrefix(t("platform.signup_reminder.subject")), html };
}

/** The sign-up page with their email filled in. In the fragment, so no server log ever holds it. */
export function continueSignupUrl(email: string, language: Language): string {
  const root = appRootDomain();
  const base = /^(localhost|127\.0\.0\.1)/.test(root) ? `http://${root}` : `https://app.${root}`;
  return `${base}/signup?lang=${language}#${new URLSearchParams({ email, [NEWS_CONSENT_PARAM]: language })}`;
}

interface LeadRow {
  id: string;
  email: string | null;
  stage: string | null;
  language: string | null;
  answers: Record<string, unknown> | null;
}

export interface SignupReminderDeps {
  now?: () => Date;
  from: string;
  send?: typeof sendHtmlEmail;
}

/** Emails of these that already run a studio: nothing to remind them of. */
async function studioOwners(service: SupabaseClient, emails: string[]): Promise<Set<string>> {
  const rows = await readAllFor<{ email: string | null }>(emails, (some, from, to) =>
    service.from("user_profiles").select("email").in("email", some).contains("role", ["tenant_admin"]).order("id").range(from, to));
  return new Set(rows.map((p) => (p.email ?? "").trim().toLowerCase()));
}

/** Emails with a founder place still open: their price is another one, so the public price would be wrong. */
async function founderPlaces(service: SupabaseClient, emails: string[]): Promise<Set<string>> {
  const rows = await readAllFor<{ email: string }>(emails, (some, from, to) =>
    service.from("platform_private_codes").select("email").in("email", some).is("ended_at", null).order("id").range(from, to));
  return new Set(rows.map((p) => p.email.trim().toLowerCase()));
}

/** Emails already tried, whatever came of it: one that failed may still have arrived, so it never goes again. */
async function alreadyTried(service: SupabaseClient, hqId: string, emails: string[]): Promise<Set<string>> {
  const rows = await readAllFor<{ recipient_email: string | null }>(emails, (some, from, to) =>
    service.from("notification_log").select("recipient_email").eq("tenant_id", hqId).eq("template_name", SIGNUP_REMINDER_TEMPLATE)
      .in("recipient_email", some).order("id").range(from, to));
  return new Set(rows.map((r) => r.recipient_email ?? ""));
}

/** What became of a claimed email. If this can't be saved the claim stays, so it still never goes twice. */
async function saveResult(service: SupabaseClient, claimId: string, result: Record<string, unknown>): Promise<void> {
  const { error } = await service.from("notification_log").update(result).eq("id", claimId);
  if (error) console.error("sign-up reminders: result not saved", claimId, error.message);
}

/** Daily: each lead the reminder is due for, once ever. */
export async function runSignupReminders(service: SupabaseClient, deps: SignupReminderDeps): Promise<{ sent: number; failed: number }> {
  const now = deps.now?.() ?? new Date();
  const today = studioDate(now);
  const counts = { sent: 0, failed: 0 };
  if (isAutoEmailRestDay(today)) return counts;

  const { data: hq, error: hqError } = await service
    .from("tenants")
    .select("id, name, subdomain, custom_domain, contact_email, legal_profile, language_default")
    .eq("subdomain", PLATFORM_HQ_SUBDOMAIN)
    .maybeSingle();
  if (hqError) throw hqError;
  if (!hq) return counts;

  const { data: ticks, error: tickError } = await service
    .from("consent_records")
    .select("lead_id, created_at")
    .eq("tenant_id", hq.id)
    .eq("kind", "marketing_email")
    .eq("source", "signup")
    .eq("granted", true)
    .gte("created_at", new Date(now.getTime() - MAX_DAYS * 86_400_000).toISOString())
    .lte("created_at", new Date(now.getTime() - MIN_HOURS * 3_600_000).toISOString())
    .order("created_at", { ascending: true })
    .limit(1000);
  if (tickError) throw tickError;
  const tickedOn = new Map<string, string>();
  for (const row of (ticks ?? []) as Array<{ lead_id: string | null; created_at: string }>) {
    const day = studioDate(new Date(row.created_at));
    if (row.lead_id && day < today) tickedOn.set(row.lead_id, day);
  }
  const ids = [...tickedOn.keys()];
  if (ids.length === 0) return counts;

  const withStudio = await trialLeadIds(service, hq.id);
  const leads = await readAllFor<LeadRow>(ids, (some, from, to) =>
    service.from("leads").select("id, email, stage, language, answers").eq("tenant_id", hq.id).in("id", some).order("id").range(from, to));
  const open = leads.filter((l) => {
    const step = signupLeadStep(l.answers);
    // From the founders page: their price is a personal one, so the public price would be wrong.
    if (founderLeadStep(l.answers)) return false;
    return !!l.email && !withStudio.has(l.id) && !["won", "lost", "trial_booked"].includes(l.stage ?? "") && (step === "email" || step === "link");
  });
  if (open.length === 0) return counts;
  const emails = [...new Set(open.map((l) => (l.email as string).trim().toLowerCase()))];
  // The latest answer decides: a stop after the tick means nothing is sent.
  const agreed = await leadsWhoAgreedToNews(service, hq.id, emails);
  const owners = await studioOwners(service, emails);
  const founders = await founderPlaces(service, emails);
  const tried = await alreadyTried(service, hq.id, emails);
  const due = open
    .filter((l) => {
      const email = (l.email as string).trim().toLowerCase();
      return agreed.has(email) && !owners.has(email) && !founders.has(email) && !tried.has(email);
    })
    // Who ticked first goes first, so nobody waits past MAX_DAYS behind newer ones.
    .sort((a, b) => (tickedOn.get(a.id) as string).localeCompare(tickedOn.get(b.id) as string));
  if (due.length > REMINDERS_PER_RUN) console.error(`sign-up reminders: ${due.length} due, sending ${REMINDERS_PER_RUN} today`);

  const address = (hq.legal_profile as { address?: unknown } | null)?.address;
  const sender = {
    name: (hq.name as string) || "OpalSwift",
    address: typeof address === "string" && address.trim() ? address.trim() : null,
    email: (hq.contact_email as string | null)?.trim() || "hello@opalswift.com",
  };
  const startedAt = Date.now();
  for (const lead of due.slice(0, REMINDERS_PER_RUN)) {
    if (Date.now() - startedAt > RUN_MS) break;
    const email = (lead.email as string).trim().toLowerCase();
    const language = languageOf(lead.language ?? hq.language_default);
    let message: { subject: string; html: string };
    try {
      const token = await signUnsubscribeToken(service, { v: 1, tid: hq.id, lid: lead.id, ch: "email" });
      message = signupReminderEmail({
        language,
        today,
        tickedOn: tickedOn.get(lead.id) as string,
        continueUrl: continueSignupUrl(email, language),
        stopUrl: `${tenantBaseUrl(hq)}/unsubscribe/${token}`,
        sender,
      });
    } catch (err) {
      // No stop link, no email. Tried again tomorrow.
      console.error("sign-up reminders: not built", lead.id, err);
      counts.failed += 1;
      continue;
    }
    // Claimed first (the database refuses a second claim while one runs): never sent twice.
    const { data: claim, error: claimError } = await service
      .from("notification_log")
      .insert({
        tenant_id: hq.id,
        recipient_email: email,
        channel: "email",
        template_name: SIGNUP_REMINDER_TEMPLATE,
        subject: message.subject,
        status: "pending",
        variables: { dunning_key: reminderKey(email), lead_id: lead.id },
      })
      .select("id")
      .single();
    if (claimError || !claim) {
      // 23505: another run has it. Anything else is ours to know about, and is tried again tomorrow.
      if (claimError?.code !== "23505") {
        console.error("sign-up reminders: not claimed", lead.id, claimError?.message);
        counts.failed += 1;
      }
      continue;
    }
    try {
      const sent = await (deps.send ?? sendHtmlEmail)({ to: email, from: deps.from, replyTo: sender.email, language, ...message });
      counts.sent += 1;
      await saveResult(service, claim.id as string, { status: "sent", sent_at: new Date().toISOString(), external_msg_id: sent.id ?? null });
    } catch (err) {
      console.error("sign-up reminders: send failed", lead.id, err);
      counts.failed += 1;
      await saveResult(service, claim.id as string, { status: "failed", failure_reason: String(err).slice(0, 500) });
    }
  }
  return counts;
}
