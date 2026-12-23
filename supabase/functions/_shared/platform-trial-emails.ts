import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import type { Language } from "./email-dist/i18n/languages.js";
import { formatCurrency, formatDate, localeFor } from "./email-dist/format.js";
import { addDaysToDay, bookingsCloseAfterTrial, PLAN_PRICE_AGOROT, PLAN_YEARLY_PER_MONTH_AGOROT } from "./email-dist/platformPlan.js";
import { STUDIO_TIME_ZONE, studioDate } from "./email-dist/studioTime.js";

/**
 * Emails to a self-serve studio's admins about the end of its free trial (owner, 23 Dec 2026):
 * - "before": 3 days before it ends: when it ends, the prices, and what happens if no plan.
 * - "ended": on the day: nothing deleted, admin pages wait for a plan, when bookings pause.
 * - "bookings_pause": 7 days after: the day new online bookings pause.
 * Each is sent once (tenants.trial_emails_sent). A studio with a plan, or with no trial end date
 * (the studios OpalSwift set up), gets none. If a day is missed, only the latest one due is sent.
 */
export type TrialEmailStage = "before" | "ended" | "bookings_pause";
const STAGES: TrialEmailStage[] = ["before", "ended", "bookings_pause"];

/** Pure: the email due today (Israel days), or null. */
export function trialEmailStage(trialEndsAt: string, now: Date, sent: readonly string[]): TrialEmailStage | null {
  const today = studioDate(now);
  const endDay = studioDate(new Date(trialEndsAt));
  const closeDay = studioDate(new Date(bookingsCloseAfterTrial(trialEndsAt)));
  let due: TrialEmailStage | null = null;
  if (today >= addDaysToDay(endDay, -3) && today < endDay) due = "before";
  if (today >= endDay && today < addDaysToDay(endDay, 7)) due = "ended";
  if (today >= addDaysToDay(endDay, 7) && today < closeDay) due = "bookings_pause";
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
}): { subject: string; html: string } {
  const he = input.language === "he";
  const end = dayInWords(input.trialEndsAt, input.language);
  const close = dayInWords(bookingsCloseAfterTrial(input.trialEndsAt), input.language);
  const money = (a: number) => formatCurrency(a, "ILS", input.language);
  const yearly = money(PLAN_YEARLY_PER_MONTH_AGOROT), yearTotal = money(PLAN_PRICE_AGOROT.year), monthly = money(PLAN_PRICE_AGOROT.month);
  const name = input.studioName;
  let subject: string;
  let lines: string[];
  if (input.stage === "before") {
    subject = he ? `תקופת הניסיון החינם ב-OpalSwift נגמרת ב-${end}` : `Your OpalSwift free trial ends on ${end}`;
    lines = he
      ? [
        `שלום, תקופת הניסיון החינם של ${name} ב-OpalSwift נגמרת ב-${end}.`,
        `כדי להמשיך, בחרו מנוי: ${yearly} לחודש בתשלום שנתי (${yearTotal} לשנה), או ${monthly} לחודש בתשלום חודשי.`,
        `אם לא תבחרו מנוי, שום דבר לא נמחק: דפי הניהול יציגו רק בחירת מנוי והורדת הנתונים, והלקוחות יוכלו להמשיך להזמין אונליין עד ${close}. קישורים לתשלום על סכומים שכבר חייבים ממשיכים לעבוד.`,
      ]
      : [
        `Hello, ${name}'s free trial of OpalSwift ends on ${end}.`,
        `To keep going, choose a plan: ${yearly} a month billed yearly (${yearTotal} a year), or ${monthly} billed monthly.`,
        `If you don't, nothing is deleted. Your admin pages will show only Choose a plan and Download your data, and your clients can keep booking online until ${close}. Links to pay money already owed keep working.`,
      ];
  } else if (input.stage === "ended") {
    subject = he ? "תקופת הניסיון החינם ב-OpalSwift הסתיימה" : "Your OpalSwift free trial has ended";
    lines = he
      ? [
        `שלום, תקופת הניסיון החינם של ${name} ב-OpalSwift הסתיימה. שום דבר לא נמחק.`,
        "בחרו מנוי כדי לפתוח שוב את דפי הניהול.",
        `הלקוחות יכולים להמשיך להזמין אונליין עד ${close}. אחר כך הזמנות חדשות מושהות עד שתבחרו מנוי. קישורים לתשלום על סכומים שכבר חייבים ממשיכים לעבוד.`,
      ]
      : [
        `Hello, ${name}'s free trial of OpalSwift has ended. Nothing has been deleted.`,
        "Choose a plan to open your admin pages again.",
        `Your clients can keep booking online until ${close}. After that, new bookings pause until you choose a plan. Links to pay money already owed keep working.`,
      ];
  } else {
    subject = he ? `הזמנות חדשות אונליין מושהות ב-${close}` : `New online bookings pause on ${close}`;
    lines = he
      ? [
        `שלום, תקופת הניסיון החינם של ${name} ב-OpalSwift הסתיימה ב-${end}.`,
        `מ-${close} הלקוחות לא יוכלו להזמין אונליין עד שתבחרו מנוי. שום דבר לא נמחק, וקישורים לתשלום על סכומים שכבר חייבים ממשיכים לעבוד.`,
      ]
      : [
        `Hello, ${name}'s free trial of OpalSwift ended on ${end}.`,
        `From ${close}, your clients can't book online until you choose a plan. Nothing has been deleted, and links to pay money already owed keep working.`,
      ];
  }
  const href = input.planUrl.replace(/"/g, "&quot;");
  const button = he ? "בחירת מנוי" : "Choose a plan";
  const html = `<!doctype html><html dir="${he ? "rtl" : "ltr"}"><body style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#1f2937">`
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
  const { data: subs } = await service.from("studio_subscriptions").select("tenant_id, card_last4").in("tenant_id", ids);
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
