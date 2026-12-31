import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import { directionOf, type Language } from "./email-dist/i18n/languages.js";
import { copyIn } from "./email-dist/i18n/copy.js";
import { formatCurrency, formatDate, localeFor } from "./email-dist/format.js";
import { addDaysToDay, type JoiningPriceStep, pauseStepStarts, PAUSE_WARN_DAYS_BEFORE, launchYearAgorot, PLAN_PRICE_AGOROT, PLAN_YEARLY_PER_MONTH_AGOROT, type PrivateOffer, founderShownStep } from "./email-dist/platformPlan.js";
import { STUDIO_TIME_ZONE, studioDate } from "./email-dist/studioTime.js";

/**
 * Emails to a self-serve studio's admins about the end of its free trial (owner, 23 Dec 2026):
 * - "before": 3 days before it ends: when it ends, the prices, and the gentle steps if no plan.
 * - "ended": on the day: nothing deleted, everything still works, and the steps' dates.
 * The steps' own emails (3 days before each, and on the day) are platform-pause-emails.ts, the
 * same for a trial, a cancelled plan and a declined card (owner, 31 Dec 2026).
 * Each is sent once (tenants.trial_emails_sent). A studio with a plan, or with no trial end date
 * (the studios OpalSwift set up), gets none. If a day is missed, only the latest one due is sent.
 */
export type TrialEmailStage = "before" | "ended";
const STAGES: TrialEmailStage[] = ["before", "ended"];

/** Pure: the email due today (Israel days), or null. */
export function trialEmailStage(trialEndsAt: string, now: Date, sent: readonly string[]): TrialEmailStage | null {
  const today = studioDate(now);
  const endDay = studioDate(new Date(trialEndsAt));
  // "ended" stops being due once the first step's own reminder is.
  const firstReminderDay = addDaysToDay(studioDate(new Date(pauseStepStarts(Date.parse(trialEndsAt)).newWork)), -PAUSE_WARN_DAYS_BEFORE);
  let due: TrialEmailStage | null = null;
  if (today >= addDaysToDay(endDay, -3) && today < endDay) due = "before";
  if (today >= endDay && today < firstReminderDay) due = "ended";
  if (!due || sent.includes(due)) return null;
  // Never send an earlier one after a later one.
  if (STAGES.slice(STAGES.indexOf(due) + 1).some((s) => sent.includes(s))) return null;
  return due;
}

function dayInWords(iso: string, language: Language): string {
  return formatDate(iso, localeFor(language), { timeZone: STUDIO_TIME_ZONE });
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] as string);

/** Pure: the email for one stage, in the admin's language. */
export function trialEmail(input: {
  stage: TrialEmailStage;
  language: Language;
  studioName: string;
  trialEndsAt: string;
  planUrl: string;
  /** What the studio pays if it chooses a plan now (studioFirstPlanPrice). */
  price?: { ownOverride: number | null; joining: JoiningPriceStep | null; offer?: PrivateOffer | null };
}): { subject: string; html: string } {
  const t = copyIn(input.language);
  const end = dayInWords(input.trialEndsAt, input.language);
  const steps = pauseStepStarts(Date.parse(input.trialEndsAt));
  const close = dayInWords(steps.bookings, input.language);
  const newWork = dayInWords(steps.newWork, input.language), admin = dayInWords(steps.admin, input.language);
  const money = (a: number) => formatCurrency(a, "ILS", input.language);
  const yearly = money(PLAN_YEARLY_PER_MONTH_AGOROT), yearTotal = money(PLAN_PRICE_AGOROT.year), monthly = money(PLAN_PRICE_AGOROT.month);
  const joining = input.price?.joining ?? null;
  const own = input.price?.ownOverride ?? null;
  const offer = input.price?.offer ?? null;
  // A founder price shows its whole path: the soft step and its months, then the normal price.
  const step = founderShownStep(offer);
  const vars = {
    name: input.studioName, end, close, newWork, admin, yearly, yearTotal, monthly, founding: money(joining ? launchYearAgorot(joining) : 0), price: money(own ?? joining?.monthlyAgorot ?? 0),
    step: money(step.agorot ?? PLAN_PRICE_AGOROT.month), stepMonths: t("platform.founder_next.months", { count: Number(step.months) || 0 }),
  };
  // trial-email-old-price: the studio's own price, never only the normal ones.
  const priceLine = own ? "before_2_own" : input.price?.offer ? "before_2_private_year" : joining ? "before_2_joining" : "before_2";
  const count = 3;
  const subject = t(`platform.trial.${input.stage}_subject`, vars);
  const lines = Array.from({ length: count }, (_, i) =>
    t(`platform.trial.${input.stage === "before" && i === 1 ? priceLine : `${input.stage}_${i + 1}`}`, vars));
  const href = input.planUrl.replace(/"/g, "&quot;");
  const button = t("platform.trial.button");
  const html = `<!doctype html><html dir="${directionOf(input.language)}"><body style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#1f2937">`
    + lines.map((l) => `<p>${esc(l)}</p>`).join("")
    + `<p><a href="${href}" style="display:inline-block;padding:10px 16px;background:#111827;color:#ffffff;text-decoration:none;border-radius:6px">${button}</a></p>`
    + `</body></html>`;
  return { subject, html };
}

export interface TrialEmailDeps {
  now?: () => Date;
  /** Sends one stage to every admin of the studio; resolves once sent. */
  send(tenantId: string, stage: TrialEmailStage, trialEndsAt: string): Promise<void>;
}

/** Daily: every studio with a trial end in the window and no plan gets the email due, once. */
export async function runTrialEmails(service: SupabaseClient, deps: TrialEmailDeps): Promise<{ sent: number }> {
  const now = deps.now?.() ?? new Date();
  const from = new Date(now.getTime() - 30 * 86_400_000).toISOString();
  const to = new Date(now.getTime() + 4 * 86_400_000).toISOString();
  const { data: tenants, error } = await service
    .from("tenants")
    .select("id, trial_ends_at, trial_emails_sent")
    .not("trial_ends_at", "is", null)
    .gte("trial_ends_at", from)
    .lte("trial_ends_at", to);
  if (error) throw new Error(error.message);
  const ids = (tenants ?? []).map((t) => t.id as string);
  if (!ids.length) return { sent: 0 };
  // Bug trial-email-plan-read-ignored (31 Dec 2026): a failed read looked like "nobody has a plan",
  // so studios that had paid would be told to choose one. Not known is not "no plan": stop.
  const { data: subs, error: subsError } = await service.from("studio_subscriptions").select("tenant_id, card_last4").in("tenant_id", ids);
  if (subsError) throw new Error(subsError.message);
  const paid = new Set(((subs ?? []) as Array<{ tenant_id: string; card_last4: string | null }>).filter((s) => s.card_last4).map((s) => s.tenant_id));
  let sent = 0;
  for (const t of (tenants ?? []) as Array<{ id: string; trial_ends_at: string; trial_emails_sent: string[] | null }>) {
    if (paid.has(t.id)) continue;
    const already = t.trial_emails_sent ?? [];
    const stage = trialEmailStage(t.trial_ends_at, now, already);
    if (!stage) continue;
    // Mark first: a crash after sending must not send it again tomorrow.
    const { error: markError } = await service.from("tenants").update({ trial_emails_sent: [...already, stage] }).eq("id", t.id);
    if (markError) {
      console.error("trial emails: could not mark", t.id, markError.message);
      continue;
    }
    try {
      await deps.send(t.id, stage, t.trial_ends_at);
      sent += 1;
    } catch (err) {
      console.error("trial emails: send failed", t.id, err);
    }
  }
  return { sent };
}
