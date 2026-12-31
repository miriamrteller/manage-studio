import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import { directionOf, type Language } from "../../email-dist/i18n/languages.js";
import { copyIn } from "../../email-dist/i18n/copy.js";
import { formatCalendarDay, formatCurrency, localeFor } from "../../email-dist/format.js";
import {
  addDaysToDay,
  addMonthsToDay,
  FOUNDER_OWNER_REMINDER_DAYS,
  founderNextPrice,
  founderSoftStep,
  type FounderNextPrice,
  JOINING_PRICE_REMINDER_DAYS,
  PLAN_PRICE_AGOROT,
} from "../../email-dist/platformPlan.js";
import { studioDate } from "../../email-dist/studioTime.js";

/**
 * A founder's next price (owner, 29 Dec 2026: "decide near the end, offer soft step up").
 * Daily, with the platform billing run:
 * 1. FOUNDER_OWNER_REMINDER_DAYS before a founder price ends, the platform owner is emailed to
 *    choose the next price, with the soft step ready (once per end date: owner_asked_for).
 * 2. JOINING_PRICE_REMINDER_DAYS before, the founder is emailed the next price. If the owner
 *    hasn't chosen, it is the soft step. Marked told (next_price_told_for) only once an email
 *    went, because the price never goes up without it (founderPriceAtCharge). A lower price
 *    chosen after that is emailed again (next_price_resend).
 */

export interface FounderOwnerDue {
  tenantId: string;
  currentAgorot: number;
  endsOn: string;
  tellOn: string;
  step: FounderNextPrice;
}

export interface FounderDue {
  tenantId: string;
  currentAgorot: number;
  endsOn: string;
  next: FounderNextPrice;
  last4: string | null;
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] as string);

function button(url: string, label: string, primary = true): string {
  const style = primary
    ? "background:#111827;color:#ffffff"
    : "background:#ffffff;color:#111827;border:1px solid #111827";
  return `<a href="${esc(url)}" style="display:inline-block;padding:10px 16px;${style};text-decoration:none;border-radius:6px;margin-inline-end:8px">${esc(label)}</a>`;
}

function page(language: Language, lines: string[], buttons: string): string {
  return `<!doctype html><html dir="${directionOf(language)}"><body style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#1f2937">`
    + lines.map((l) => `<p>${esc(l)}</p>`).join("")
    + `<p>${buttons}</p></body></html>`;
}

function monthsText(t: ReturnType<typeof copyIn>, months: number): string {
  return t("platform.founder_next.months", { count: months });
}

/** Pure: the founder's email with their next price, in the admin's language. */
export function founderNextEmail(input: {
  language: Language;
  studioName: string;
  currentAgorot: number;
  endsOn: string;
  next: FounderNextPrice;
  last4: string | null;
  planUrl: string;
}): { subject: string; html: string } {
  const t = copyIn(input.language);
  const locale = localeFor(input.language);
  const date = formatCalendarDay(input.endsOn, locale);
  const money = (agorot: number) => formatCurrency(agorot, "ILS", input.language);
  const card = input.last4 ? t("platform.renewal.card", { last4: input.last4 }) : "";
  const next = founderNextPrice(input.next);
  const normal = money(PLAN_PRICE_AGOROT.month);
  const price = next.agorot == null
    ? t("platform.founder_next.normal", { normal, card })
    : t(next.ask ? "platform.founder_next.step_ask" : "platform.founder_next.step", {
      amount: money(next.agorot),
      card,
      months: monthsText(t, Number(next.months)),
      normal_on: formatCalendarDay(addMonthsToDay(input.endsOn, Number(next.months)), locale),
      normal,
    });
  const lines = [
    t("platform.founder_next.thanks", { studio: input.studioName, current: money(input.currentAgorot), date }),
    price,
    t("platform.founder_next.cancel", { date }),
  ];
  return {
    subject: t("platform.founder_next.subject", { date }),
    html: page(input.language, lines, button(input.planUrl, t("platform.renewal.button"))),
  };
}

/** Pure: the platform owner's reminder to choose a founder's next price. */
export function founderOwnerEmail(input: {
  language: Language;
  studioName: string;
  currentAgorot: number;
  endsOn: string;
  tellOn: string;
  step: FounderNextPrice;
  chooseUrl: string;
}): { subject: string; html: string } {
  const t = copyIn(input.language);
  const locale = localeFor(input.language);
  const money = (agorot: number) => formatCurrency(agorot, "ILS", input.language);
  const step = founderNextPrice(input.step);
  const lines = [
    t("platform.founder_owner.line", {
      studio: input.studioName,
      current: money(input.currentAgorot),
      date: formatCalendarDay(input.endsOn, locale),
      tell_on: formatCalendarDay(input.tellOn, locale),
    }),
  ];
  if (step.agorot != null) {
    lines.push(t("platform.founder_owner.ready", {
      amount: money(step.agorot),
      months: monthsText(t, Number(step.months)),
      normal: money(PLAN_PRICE_AGOROT.month),
    }));
  }
  const sep = input.chooseUrl.includes("?") ? "&" : "?";
  const buttons = (step.agorot != null ? button(`${input.chooseUrl}${sep}use=step`, t("platform.founder_owner.use")) : "")
    + button(input.chooseUrl, t("platform.founder_owner.other"), step.agorot == null);
  return { subject: t("platform.founder_owner.subject", { studio: input.studioName }), html: page(input.language, lines, buttons) };
}

type Row = {
  tenant_id: string;
  monthly_amount_agorot: number | null;
  joining_price_until: string;
  owner_asked_for: string | null;
  next_price_set: boolean | null;
  next_price_agorot: number | null;
  next_price_months: number | null;
  next_price_ask: boolean | null;
  next_price_told_for: string | null;
  next_price_resend: boolean | null;
  card_last4: string | null;
  updated_at: string;
  shown_step_agorot: number | null;
  shown_step_months: number | null;
};

const COLUMNS =
  "tenant_id, monthly_amount_agorot, joining_price_until, owner_asked_for, next_price_set, next_price_agorot, next_price_months, next_price_ask, next_price_told_for, next_price_resend, card_last4, updated_at, shown_step_agorot, shown_step_months";

async function endingWithin(service: SupabaseClient, today: string, days: number): Promise<Row[]> {
  const { data, error } = await service
    .from("studio_subscriptions")
    .select(COLUMNS)
    .eq("founder_price_ask", true)
    .eq("billing_interval", "month")
    .eq("cancel_at_period_end", false)
    .gt("joining_price_until", today)
    .lte("joining_price_until", addDaysToDay(today, days));
  if (error) throw new Error(error.message);
  return (data ?? []) as Row[];
}

/** The daily run. sendFounder returns how many people it emailed. */
export async function runFounderPrices(
  service: SupabaseClient,
  deps: {
    now?: () => Date;
    sendOwner(due: FounderOwnerDue): Promise<void>;
    sendFounder(due: FounderDue): Promise<number>;
  },
): Promise<{ owner: number; founders: number }> {
  const today = studioDate((deps.now ?? (() => new Date()))());
  const { data: offer, error: offerError } = await service.from("platform_private_offer").select("step_agorot, step_months").maybeSingle();
  if (offerError) throw new Error(offerError.message);
  const step = founderSoftStep((offer ?? null) as { step_agorot: number | null; step_months: number | null } | null);
  let owner = 0;
  let founders = 0;

  for (const s of await endingWithin(service, today, FOUNDER_OWNER_REMINDER_DAYS)) {
    if (s.next_price_set || s.owner_asked_for === s.joining_price_until) continue;
    // Mark first: a crash after sending must not email the owner again tomorrow.
    const { error } = await service.from("studio_subscriptions").update({ owner_asked_for: s.joining_price_until }).eq("tenant_id", s.tenant_id);
    if (error) {
      console.error("founder price: could not mark owner reminder", s.tenant_id, error.message);
      continue;
    }
    try {
      await deps.sendOwner({
        tenantId: s.tenant_id,
        currentAgorot: Number(s.monthly_amount_agorot),
        endsOn: s.joining_price_until,
        tellOn: addDaysToDay(s.joining_price_until, -JOINING_PRICE_REMINDER_DAYS),
        step: s.shown_step_agorot != null ? founderNextPrice({ agorot: s.shown_step_agorot, months: s.shown_step_months, ask: false }) : step,
      });
      owner += 1;
    } catch (err) {
      console.error("founder price: owner reminder failed", s.tenant_id, err);
    }
  }

  for (const s of await endingWithin(service, today, JOINING_PRICE_REMINDER_DAYS)) {
    if (s.next_price_told_for === s.joining_price_until && !s.next_price_resend) continue;
    // Nothing chosen: the step the founder was shown before paying, else the soft step.
    const next = s.next_price_set
      ? founderNextPrice({ agorot: s.next_price_agorot, months: s.next_price_months, ask: s.next_price_ask === true })
      : s.shown_step_agorot != null
      ? founderNextPrice({ agorot: s.shown_step_agorot, months: s.shown_step_months, ask: false })
      : step;
    // The founder is marked told only after an email went: the price never rises without it.
    let sent = 0;
    try {
      sent = await deps.sendFounder({
        tenantId: s.tenant_id,
        currentAgorot: Number(s.monthly_amount_agorot),
        endsOn: s.joining_price_until,
        next,
        last4: s.card_last4,
      });
    } catch (err) {
      console.error("founder price: founder email failed", s.tenant_id, err);
      continue;
    }
    if (sent < 1) continue;
    const { error } = await service
      .from("studio_subscriptions")
      .update({
        next_price_agorot: next.agorot,
        next_price_months: next.months,
        next_price_ask: next.ask,
        next_price_set: true,
        next_price_told_for: s.joining_price_until,
        next_price_resend: false,
      })
      .eq("tenant_id", s.tenant_id)
      // Only if nothing changed while the email went: a new choice is emailed again tomorrow.
      .eq("updated_at", s.updated_at);
    if (error) console.error("founder price: could not mark told", s.tenant_id, error.message);
    else founders += 1;
  }
  return { owner, founders };
}
