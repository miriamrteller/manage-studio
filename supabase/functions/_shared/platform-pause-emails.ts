import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import { directionOf, type Language } from "./email-dist/i18n/languages.js";
import { copyIn } from "./email-dist/i18n/copy.js";
import { formatDate, localeFor } from "./email-dist/format.js";
import {
  addDaysToDay,
  pauseStepStarts,
  PAUSE_CHECK_IN_DAYS,
  PAUSE_STEPS,
  PAUSE_WARN_DAYS_BEFORE,
  PLATFORM_HQ_SUBDOMAIN,
  planEndedOn,
  planEndReason,
  type PauseStep,
  stoppedPayingAt,
} from "./email-dist/platformPlan.js";
import { STUDIO_TIME_ZONE, studioDate } from "./email-dist/studioTime.js";

/**
 * Kind emails to a studio that stopped paying (owner, 31 Dec 2026: "warn in enough time b4",
 * "keep every single interaction friendly and caring"). One rule for an ended free trial, a
 * cancelled plan that ran out and a card declined on every try (PAUSE_STEP_DAYS):
 * - "stopped": the day a cancelled plan ends. (A trial has its own "ended" email,
 *   platform-trial-emails.ts, and a declined card's last-try email already gives the steps.)
 * - "check_in": PAUSE_CHECK_IN_DAYS days after it stopped, a caring "is everything OK?" (every reason).
 * - "<step>_soon": PAUSE_WARN_DAYS_BEFORE days before each step; "<step>": on its day.
 * Each goes once per time the studio stops (tenants.pause_emails_sent, "<day it stopped>:<email>"),
 * marked before it is sent. If days are missed, only the latest one due goes. Studios OpalSwift
 * set up (no trial end, no plan), HQ and running plans get none. Every email says nothing was
 * deleted, that paying opens everything again, and to reply for help.
 */
export type PauseEmail = "stopped" | "check_in" | PauseStep | `${PauseStep}_soon`;
export type PauseReason = "trial" | "cancelled" | "unpaid";

/** In the order they go. */
const ORDER: PauseEmail[] = ["stopped", "check_in", ...PAUSE_STEPS.flatMap((s) => [`${s}_soon` as const, s])];

/** Pure: the day each email is due ("YYYY-MM-DD", Israel), for a studio that stopped at `stoppedAt`. */
export function pauseEmailDays(stoppedAt: number, reason: PauseReason): Partial<Record<PauseEmail, string>> {
  const starts = pauseStepStarts(stoppedAt);
  const days: Partial<Record<PauseEmail, string>> = {};
  const stopDay = studioDate(new Date(stoppedAt));
  if (reason === "cancelled") days.stopped = stopDay;
  days.check_in = addDaysToDay(stopDay, PAUSE_CHECK_IN_DAYS);
  for (const step of PAUSE_STEPS) {
    const day = studioDate(new Date(starts[step]));
    days[`${step}_soon`] = addDaysToDay(day, -PAUSE_WARN_DAYS_BEFORE);
    days[step] = day;
  }
  return days;
}

/** Pure: the email due today, or null. `sent` holds this stop's emails already sent. */
export function pauseEmailDue(stoppedAt: number, reason: PauseReason, now: Date, sent: readonly string[]): PauseEmail | null {
  const today = studioDate(now);
  const days = pauseEmailDays(stoppedAt, reason);
  const due = ORDER.filter((e) => days[e] !== undefined && (days[e] as string) <= today).pop() ?? null;
  if (!due || sent.includes(due)) return null;
  // Never an earlier one after a later one.
  if (ORDER.slice(ORDER.indexOf(due) + 1).some((e) => sent.includes(e))) return null;
  return due;
}

/** Pure: the email, in the admin's language. */
export function pauseEmail(input: {
  email: PauseEmail;
  reason: PauseReason;
  language: Language;
  studioName: string;
  stoppedAt: number;
  planUrl: string;
}): { subject: string; html: string } {
  const t = copyIn(input.language);
  const day = (iso: string) => formatDate(iso, localeFor(input.language), { timeZone: STUDIO_TIME_ZONE });
  const starts = pauseStepStarts(input.stoppedAt);
  const step = input.email.replace(/_soon$/, "") as PauseStep | "stopped" | "check_in";
  // The day a trial or plan stopped is its last full day: the day before the moment it stopped.
  const stoppedDay = input.reason === "trial" ? new Date(input.stoppedAt).toISOString() : new Date(input.stoppedAt - 86_400_000).toISOString();
  const vars = {
    name: input.studioName,
    stopped: day(stoppedDay),
    date: step === "stopped" || step === "check_in" ? "" : day(starts[step]),
    newWork: day(starts.newWork),
    admin: day(starts.admin),
    close: day(starts.bookings),
  };
  const subject = t(`platform.pause.${input.email}_subject`, vars);
  const lines = [
    t(`platform.pause.intro_${input.reason}`, vars),
    t(`platform.pause.${input.email}_body`, vars),
    t("platform.pause.always"),
    t("platform.pause.help"),
  ];
  const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] as string);
  const href = input.planUrl.replace(/"/g, "&quot;");
  const button = t(input.reason === "unpaid" ? "platform.pause.button_card" : "platform.pause.button_plan");
  const html = `<!doctype html><html dir="${directionOf(input.language)}"><body style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#1f2937">`
    + lines.map((l) => `<p>${esc(l)}</p>`).join("")
    + `<p><a href="${href}" style="display:inline-block;padding:10px 16px;background:#111827;color:#ffffff;text-decoration:none;border-radius:6px">${button}</a></p>`
    + `</body></html>`;
  return { subject, html };
}

export interface PauseEmailDeps {
  now?: () => Date;
  /** Sends one email to every admin of the studio; resolves once sent. */
  send(tenantId: string, email: PauseEmail, reason: PauseReason, stoppedAt: number): Promise<void>;
}

interface TenantRow { id: string; subdomain: string | null; trial_ends_at: string | null; pause_emails_sent: string[] | null }
interface SubRow {
  tenant_id: string;
  card_last4: string | null;
  next_charge_on: string | null;
  failed_attempts: number | null;
  cancel_at_period_end: boolean | null;
  founder: boolean | null;
  free_until: string | null;
}

/** The longest a stop stays in view: the last step's email, and a few days to catch a missed run. */
const LOOK_BACK_DAYS = 35;

/** Daily, on run-platform-billing: every studio that stopped paying gets the email due, once. */
export async function runPauseEmails(service: SupabaseClient, deps: PauseEmailDeps): Promise<{ sent: number }> {
  const now = deps.now?.() ?? new Date();
  const from = new Date(now.getTime() - (LOOK_BACK_DAYS + 10) * 86_400_000);
  const fromDay = studioDate(from);
  // Stopped plans: cancelled, or declined on every try; and trials that ended in the window.
  const { data: stoppedSubs, error: subsError } = await service
    .from("studio_subscriptions")
    .select("tenant_id, card_last4, next_charge_on, failed_attempts, cancel_at_period_end, founder, free_until")
    .or("cancel_at_period_end.eq.true,failed_attempts.gte.3")
    .gte("next_charge_on", fromDay)
    .limit(1000); // ok(limit): far more stopped studios than OpalSwift has; the next day picks up the rest.
  if (subsError) throw new Error(subsError.message);
  const { data: trials, error: trialsError } = await service
    .from("tenants")
    .select("id, subdomain, trial_ends_at, pause_emails_sent")
    .not("trial_ends_at", "is", null)
    .gte("trial_ends_at", from.toISOString())
    .lte("trial_ends_at", now.toISOString())
    .limit(1000); // ok(limit): as above.
  if (trialsError) throw new Error(trialsError.message);
  const subIds = ((stoppedSubs ?? []) as SubRow[]).map((s) => s.tenant_id);
  const trialIds = ((trials ?? []) as TenantRow[]).map((t) => t.id);
  const ids = [...new Set([...subIds, ...trialIds])];
  if (!ids.length) return { sent: 0 };
  const [{ data: tenants, error: tenantsError }, { data: subs, error: allSubsError }] = await Promise.all([
    // ok(no-limit): one row per id, and ids is at most the two limited lists above.
    service.from("tenants").select("id, subdomain, trial_ends_at, pause_emails_sent").in("id", ids),
    // ok(no-limit): one row per studio, as above.
    service.from("studio_subscriptions").select("tenant_id, card_last4, next_charge_on, failed_attempts, cancel_at_period_end, founder, free_until").in("tenant_id", ids),
  ]);
  if (tenantsError) throw new Error(tenantsError.message);
  if (allSubsError) throw new Error(allSubsError.message);
  const subOf = new Map(((subs ?? []) as SubRow[]).map((s) => [s.tenant_id, s]));
  let sent = 0;
  for (const t of (tenants ?? []) as TenantRow[]) {
    if (t.subdomain === PLATFORM_HQ_SUBDOMAIN) continue;
    const sub = subOf.get(t.id) ?? null;
    const ended = sub ? planEndedOn(sub, now) : null;
    // A running plan (a saved card that hasn't stopped) is paying: nothing to say.
    if (sub?.card_last4 && !ended) continue;
    const stoppedAt = stoppedPayingAt({ trialEndsAt: t.trial_ends_at, planEndedOn: ended });
    if (stoppedAt === null || stoppedAt > now.getTime()) continue;
    const reason: PauseReason = ended
      ? (planEndReason(sub as SubRow) === "unpaid" ? "unpaid" : "cancelled")
      : "trial";
    const tag = `${studioDate(new Date(stoppedAt))}:`;
    const all = t.pause_emails_sent ?? [];
    const sentNow = all.filter((x) => x.startsWith(tag)).map((x) => x.slice(tag.length));
    const email = pauseEmailDue(stoppedAt, reason, now, sentNow);
    if (!email) continue;
    // Mark first: a crash after sending must not send it again tomorrow.
    const { error: markError } = await service.from("tenants").update({ pause_emails_sent: [...all, `${tag}${email}`] }).eq("id", t.id);
    if (markError) {
      console.error("pause emails: could not mark", t.id, markError.message);
      continue;
    }
    try {
      await deps.send(t.id, email, reason, stoppedAt);
      sent += 1;
    } catch (err) {
      console.error("pause emails: send failed", t.id, err);
    }
  }
  return { sent };
}
