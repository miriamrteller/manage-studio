import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import { directionOf, type Language } from "../../email-dist/i18n/languages.js";
import { copyIn } from "../../email-dist/i18n/copy.js";
import { formatCalendarDay, formatCurrency, localeFor } from "../../email-dist/format.js";
import { addDaysToDay, JOINING_PRICE_REMINDER_DAYS, planPaymentAgorot, savedPlanCharge, YEARLY_RENEWAL_REMINDER_DAYS } from "../../email-dist/platformPlan.js";
import { studioDate } from "../../email-dist/studioTime.js";
import { FOUNDER_FREE_UNTIL } from "./platform-billing-charge.ts";

/**
 * The email YEARLY_RENEWAL_REMINDER_DAYS before a yearly plan renews (owner, 23 Dec 2026;
 * platform terms §3): the amount, the date and how to cancel. Sent once per renewal date
 * (studio_subscriptions.renewal_reminder_for). Not sent when the plan is cancelled, is switching
 * to monthly, or the renewal won't be charged (founder or free until then).
 */
export interface RenewalDue {
  /** "yearly": the yearly plan renews. "joining_end": the monthly launch offer's 3 months end. */
  kind?: "yearly" | "joining_end";
  tenantId: string;
  renewsOn: string;
  amountAgorot: number;
  last4: string | null;
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] as string);

/** Pure: the reminder, in the admin's language. */
export function renewalReminderEmail(input: {
  kind?: "yearly" | "joining_end";
  language: Language;
  studioName: string;
  renewsOn: string;
  amountAgorot: number;
  last4: string | null;
  planUrl: string;
}): { subject: string; html: string } {
  const t = copyIn(input.language);
  const date = formatCalendarDay(input.renewsOn, localeFor(input.language));
  const amount = formatCurrency(input.amountAgorot, "ILS", input.language);
  const card = input.last4 ? t("platform.renewal.card", { last4: input.last4 }) : "";
  const key = input.kind === "joining_end" ? "platform.joining_end" : "platform.renewal";
  const subject = t(`${key}.subject`, { date });
  const lines = [
    t(`${key}.line`, { studio: input.studioName, date, amount, card }),
    t(`${key}.cancel`, { date }),
  ];
  const button = t("platform.renewal.button");
  const html = `<!doctype html><html dir="${directionOf(input.language)}"><body style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#1f2937">`
    + lines.map((l) => `<p>${esc(l)}</p>`).join("")
    + `<p><a href="${esc(input.planUrl)}" style="display:inline-block;padding:10px 16px;background:#111827;color:#ffffff;text-decoration:none;border-radius:6px">${button}</a></p>`
    + `</body></html>`;
  return { subject, html };
}

/**
 * Daily: every yearly plan renewing within the reminder window gets its reminder, once; and so
 * does every monthly launch offer whose 3 months end within JOINING_PRICE_REMINDER_DAYS
 * ("We email you before it changes"). Both are marked in renewal_reminder_for.
 */
export async function runRenewalReminders(
  service: SupabaseClient,
  deps: { now?: () => Date; send(due: RenewalDue): Promise<void> },
): Promise<{ sent: number }> {
  const today = studioDate((deps.now ?? (() => new Date()))());
  const until = addDaysToDay(today, YEARLY_RENEWAL_REMINDER_DAYS);
  const { data, error } = await service
    .from("studio_subscriptions")
    .select("tenant_id, billing_interval, pending_interval, cancel_at_period_end, next_charge_on, renewal_reminder_for, founder, free_until, monthly_amount_agorot, joining_price_until, card_last4")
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
    const plan = savedPlanCharge({
      billingInterval: "year",
      pendingInterval: (s.pending_interval as "month" | "year" | null) ?? null,
      monthlyAmountAgorot: s.monthly_amount_agorot as number | null,
      joiningPriceUntil: (s.joining_price_until as string | null) ?? null,
    }, renewsOn);
    try {
      await deps.send({ tenantId, renewsOn, amountAgorot: planPaymentAgorot("year", { overrideAgorot: plan.overrideAgorot }), last4: (s.card_last4 as string | null) ?? null });
      sent += 1;
    } catch (err) {
      console.error("renewal reminder: send failed", tenantId, err);
    }
  }

  const joiningUntil = addDaysToDay(today, JOINING_PRICE_REMINDER_DAYS);
  const { data: joining, error: joiningError } = await service
    .from("studio_subscriptions")
    .select("tenant_id, cancel_at_period_end, joining_price_until, renewal_reminder_for, card_last4")
    .eq("billing_interval", "month")
    .eq("cancel_at_period_end", false)
    // A founder price has its own email with the next price (platform-founder-price.ts).
    .eq("founder_price_ask", false)
    .gt("joining_price_until", today)
    .lte("joining_price_until", joiningUntil);
  if (joiningError) throw new Error(joiningError.message);
  for (const s of (joining ?? []) as Array<Record<string, unknown>>) {
    const endsOn = s.joining_price_until as string;
    if (s.renewal_reminder_for === endsOn || !s.card_last4) continue;
    const tenantId = s.tenant_id as string;
    const { error: markError } = await service.from("studio_subscriptions").update({ renewal_reminder_for: endsOn }).eq("tenant_id", tenantId);
    if (markError) {
      console.error("joining price reminder: could not mark", tenantId, markError.message);
      continue;
    }
    try {
      await deps.send({ kind: "joining_end", tenantId, renewsOn: endsOn, amountAgorot: planPaymentAgorot("month"), last4: (s.card_last4 as string | null) ?? null });
      sent += 1;
    } catch (err) {
      console.error("joining price reminder: send failed", tenantId, err);
    }
  }
  return { sent };
}
