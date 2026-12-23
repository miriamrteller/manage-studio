import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import type { Language } from "../../email-dist/i18n/languages.js";
import { formatCalendarDay, formatCurrency, localeFor } from "../../email-dist/format.js";
import { addDaysToDay, planPaymentAgorot, YEARLY_RENEWAL_REMINDER_DAYS } from "../../email-dist/platformPlan.js";
import { studioDate } from "../../email-dist/studioTime.js";
import { FOUNDER_FREE_UNTIL } from "./platform-billing-charge.ts";

/**
 * The email YEARLY_RENEWAL_REMINDER_DAYS before a yearly plan renews (owner, 23 Dec 2026;
 * platform terms §3): the amount, the date and how to cancel. Sent once per renewal date
 * (studio_subscriptions.renewal_reminder_for). Not sent when the plan is cancelled, is switching
 * to monthly, or the renewal won't be charged (founder or free until then).
 */
export interface RenewalDue {
  tenantId: string;
  renewsOn: string;
  amountAgorot: number;
  last4: string | null;
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] as string);

/** Pure: the reminder, in the admin's language. */
export function renewalReminderEmail(input: {
  language: Language;
  studioName: string;
  renewsOn: string;
  amountAgorot: number;
  last4: string | null;
  planUrl: string;
}): { subject: string; html: string } {
  const he = input.language === "he";
  const date = formatCalendarDay(input.renewsOn, localeFor(input.language));
  const amount = formatCurrency(input.amountAgorot, "ILS", input.language);
  const card = input.last4 ? (he ? ` בכרטיס •••• ${input.last4}` : ` to card •••• ${input.last4}`) : "";
  const subject = he ? `המנוי השנתי ב-OpalSwift מתחדש ב-${date}` : `Your OpalSwift yearly plan renews on ${date}`;
  const lines = he
    ? [
      `שלום, המנוי השנתי של ${input.studioName} ב-OpalSwift מתחדש ב-${date}. נחייב ${amount}${card}.`,
      `כדי לבטל, היכנסו להגדרות ← תשלומים ← המנוי שלכם ב-OpalSwift ולחצו על ביטול מנוי לפני ${date}. אחרי החידוש אין החזר על השנה.`,
    ]
    : [
      `Hello, ${input.studioName}'s OpalSwift yearly plan renews on ${date}. We'll charge ${amount}${card}.`,
      `To cancel, go to Settings → Payments → Your OpalSwift plan and press Cancel plan before ${date}. Once it renews, the year isn't refunded.`,
    ];
  const button = he ? "המנוי שלכם" : "Your plan";
  const html = `<!doctype html><html dir="${he ? "rtl" : "ltr"}"><body style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#1f2937">`
    + lines.map((l) => `<p>${esc(l)}</p>`).join("")
    + `<p><a href="${esc(input.planUrl)}" style="display:inline-block;padding:10px 16px;background:#111827;color:#ffffff;text-decoration:none;border-radius:6px">${button}</a></p>`
    + `</body></html>`;
  return { subject, html };
}

/** Daily: every yearly plan renewing within the reminder window gets its reminder, once. */
export async function runRenewalReminders(
  service: SupabaseClient,
  deps: { now?: () => Date; send(due: RenewalDue): Promise<void> },
): Promise<{ sent: number }> {
  const today = studioDate((deps.now ?? (() => new Date()))());
  const until = addDaysToDay(today, YEARLY_RENEWAL_REMINDER_DAYS);
  const { data, error } = await service
    .from("studio_subscriptions")
    .select("tenant_id, billing_interval, pending_interval, cancel_at_period_end, next_charge_on, renewal_reminder_for, founder, free_until, monthly_amount_agorot, card_last4")
    .eq("billing_interval", "year")
    .eq("cancel_at_period_end", false)
    .gt("next_charge_on", today)
    .lte("next_charge_on", until);
  if (error) throw new Error(error.message);
  let sent = 0;
  for (const s of (data ?? []) as Array<Record<string, unknown>>) {
    const renewsOn = s.next_charge_on as string;
    if (s.renewal_reminder_for === renewsOn) continue;
    if (s.pending_interval === "month") continue;
    if (!s.card_last4) continue;
    if (s.founder && renewsOn < FOUNDER_FREE_UNTIL) continue;
    if (s.free_until && renewsOn < (s.free_until as string)) continue;
    const tenantId = s.tenant_id as string;
    // Mark first: a crash after sending must not send it again tomorrow.
    const { error: markError } = await service.from("studio_subscriptions").update({ renewal_reminder_for: renewsOn }).eq("tenant_id", tenantId);
    if (markError) {
      console.error("renewal reminder: could not mark", tenantId, markError.message);
      continue;
    }
    const override = Number(s.monthly_amount_agorot) > 0 ? Number(s.monthly_amount_agorot) : null;
    try {
      await deps.send({ tenantId, renewsOn, amountAgorot: planPaymentAgorot("year", { overrideAgorot: override }), last4: (s.card_last4 as string | null) ?? null });
      sent += 1;
    } catch (err) {
      console.error("renewal reminder: send failed", tenantId, err);
    }
  }
  return { sent };
}
