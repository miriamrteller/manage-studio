import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import { TakbullApiError, takbullTokenOutcome, type TakbullApi, type TakbullChargeTokenRequest } from "./client.ts";
import { takbullApiForPlatform } from "./index.ts";
import { PLAN_AFTER_CHARGE_COLUMNS, planAfterCharge, settleSavedPlanCharge } from "./platform-billing-settle.ts";
import {
  loadStudioPayer,
  PLATFORM_ORDER_PREFIX,
  planLine,
  platformBillingIpnUrl,
  type StudioPayer,
} from "./platform-billing.ts";
import { studioDate } from "../../email-dist/studioTime.js";
import { isLivePrice, lastPlanTryDay, monthOfDay, nextChargeAfterPayment, nextPlanTryDay, pauseStepStarts, PLAN_RETRY_DAYS, planPaymentAgorot, type PlanInterval, stoppedPayingAt } from "../../email-dist/platformPlan.js";
import { formatDate, localeFor } from "../../email-dist/format.js";
import { STUDIO_TIME_ZONE } from "../../email-dist/studioTime.js";
import { directionOf, type Language } from "../../email-dist/i18n/languages.js";
import { copyIn } from "../../email-dist/i18n/copy.js";

/**
 * OpalSwift's own billing of studios, step B3 (docs/plans/TAKBULL-INTEGRATION.md): the plan's
 * charge on each studio's saved card, with ChargeToken on OpalSwift's own Takbull account:
 * monthly or yearly (owner, 23 Dec 2026), on the day the paid period started.
 *
 * - Due: a saved card and a next charge date of today or earlier. Retries after a decline on
 *   days 3 and 7 from that date, then no more until the studio adds a new card. The studio
 *   keeps working (owner decision: banner only).
 * - Never two charges for one period: a period with a successful charge is not charged again,
 *   and a charge whose answer we didn't get (network, timeout) stays pending and blocks that
 *   month until it is checked, rather than risk a second charge.
 * - Founders pay nothing before 2027-01-01; nobody is charged before their free_until date.
 * - A studio that cancelled is not charged again (its plan runs to the end of the paid period).
 * - Only when the platform owner has switched charging on (platform_billing_settings).
 * - Success is ChargeToken's own answer, read by takbullTokenOutcome (internalCode 0 and order
 *   status 3). Any other status that isn't a failure stays pending and is never charged again. ChargeToken gives
 *   Takbull's order number, not a transaction number, so there is nothing for GetTransaction.
 */

/** Days after the due date for attempt 1, 2 and 3 (one rule, in packages/shared). */
export const RETRY_DAYS = PLAN_RETRY_DAYS;
/** Founders are free until the end of 2026 (owner decision). */
export const FOUNDER_FREE_UNTIL = "2027-01-01";
/** ChargeToken order statuses that mean nothing was charged: Failed, Cancelled, Removed, Abandoned. */
export const FAILED_ORDER_STATUSES = new Set([1, 5, 7, 9]);
/** A charge Takbull answered without saying "completed": it may still go through, so it blocks the month. */
export const UNCLEAR_STATUS = "unclear_status";

export interface DueSubscription {
  tenant_id: string;
  monthly_amount_agorot: number | null;
  founder: boolean | null;
  free_until: string | null;
  next_charge_on: string | null;
  failed_attempts: number | null;
  /** A card saved after the last failed try earns one more try (bug returning-studio-one-period). */
  card_saved_at?: string | null;
  last_failed_at?: string | null;
  billing_interval?: PlanInterval | null;
  /** "Switch to yearly" (or back): applies from this payment on. */
  pending_interval?: PlanInterval | null;
  cancel_at_period_end?: boolean | null;
  /** The joining price runs until this day (monthly only), then the normal price. */
  joining_price_until?: string | null;
  /** A founder price: the next price is the owner's choice (PlanAfterChargeInput). */
  founder_price_ask?: boolean | null;
  next_price_agorot?: number | null;
  next_price_months?: number | null;
  next_price_ask?: boolean | null;
  next_price_told_for?: string | null;
}

/** Pure: "YYYY-MM-DD" plus n days. */
export function addDays(date: string, n: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Pure: when this studio's next attempt is due, or null when it has used its three tries. */
export function nextAttemptOn(sub: Pick<DueSubscription, "next_charge_on" | "failed_attempts">): string | null {
  if (!sub.next_charge_on) return null;
  return nextPlanTryDay(sub.next_charge_on, Number(sub.failed_attempts) || 0);
}

/**
 * Pure: a card was saved after the last failed try. A plan that used its tries
 * gets exactly one more, so a new card is charged even when the straight-away
 * charge never ran; a decline on it moves last_failed_at past the card again.
 */
export function newCardSinceLastTry(sub: Pick<DueSubscription, "card_saved_at" | "last_failed_at">): boolean {
  if (!sub.card_saved_at || !sub.last_failed_at) return false;
  return Date.parse(sub.card_saved_at) > Date.parse(sub.last_failed_at);
}

/** Pure: why this studio is not charged today, or null when it is. */
export function skipReason(sub: DueSubscription, today: string, force = false, owedOnly = false): SkipReason | null {
  if (!sub.next_charge_on) return "no_date";
  if (sub.cancel_at_period_end) return "cancelled";
  if (sub.founder && today < FOUNDER_FREE_UNTIL) return "founder";
  if (sub.free_until && today < sub.free_until) return "free";
  // A new card pays what is owed now, past the retry days, and never a period not yet due: the
  // date is read here, in the run, so a period paid meanwhile is not followed by the next one.
  if (owedOnly) return sub.next_charge_on <= today ? null : "not_due";
  if (force) return null;
  const on = nextAttemptOn(sub);
  if (on === null) return newCardSinceLastTry(sub) ? null : "out_of_retries";
  return on <= today ? null : "not_due";
}

/** Pure: the ChargeToken request: our payment id as the order, OpalSwift's receipt with it. */
export function buildPlatformTokenCharge(input: {
  paymentId: string;
  amountAgorot: number;
  interval?: PlanInterval;
  language: Language;
  payer: StudioPayer;
  documentType?: number;
  ipnUrl: string;
  token: string;
}): TakbullChargeTokenRequest {
  const total = input.amountAgorot / 100;
  const line = planLine(input.language, input.interval === "year" ? "year" : "month");
  return {
    order_reference: `${PLATFORM_ORDER_PREFIX}${input.paymentId}`,
    OrderTotalSum: total,
    IPNAddress: input.ipnUrl,
    Language: input.language,
    Currency: "ILS",
    CustomerFullName: input.payer.name,
    Customer: {
      CustomerFullName: input.payer.name,
      ...(input.payer.email ? { Email: input.payer.email } : {}),
      ...(input.payer.businessNumber ? { IdentityNumber: input.payer.businessNumber } : {}),
    },
    DealType: 1,
    CreateDocument: true,
    ...(input.documentType ? { DocumentType: input.documentType } : {}),
    Products: [{ ProductName: line, Description: line, Price: total, Quantity: 1 }],
    CreditCard: { CardExternalToken: input.token },
  };
}

export type SkipReason =
  | "no_date"
  | "cancelled"
  | "founder"
  | "free"
  | "not_due"
  | "out_of_retries"
  | "already_paid"
  | "pending"
  | "claimed"
  | "no_card";

export type StudioOutcome =
  | { tenantId: string; result: "succeeded"; paymentId: string; period: string }
  | { tenantId: string; result: "declined"; paymentId: string; period: string; nextTryOn: string | null }
  | { tenantId: string; result: "error" | "unclear"; paymentId: string; period: string; message: string }
  | { tenantId: string; result: "skipped"; reason: SkipReason };

export type RunResult =
  | { ok: true; studios: StudioOutcome[] }
  | { ok: false; code: "charging_off" | "not_set_up" };

export interface DeclineEmail {
  tenantId: string;
  amountAgorot: number;
  nextTryOn: string | null;
  /** The payment's due day: after the last try, the pause steps count from it. */
  dueOn: string | null;
}

interface Deps {
  api?: TakbullApi;
  now?: () => Date;
  /** Tells the studio's admins a charge was declined (the run carries on if it fails). */
  notifyDeclined?: (email: DeclineEmail) => Promise<void>;
}

/**
 * The daily run (cron), or one studio now (the platform owner's "Charge now" on the dev
 * website: `tenantId` and `force` skip the date and the retry schedule, nothing else).
 */
export async function runPlatformBilling(
  service: SupabaseClient,
  opts: { tenantId?: string; force?: boolean; owedOnly?: boolean } = {},
  deps: Deps = {},
): Promise<RunResult> {
  const { data: settings } = await service.from("platform_billing_settings").select("charging_enabled").maybeSingle();
  if (settings?.charging_enabled !== true) return { ok: false, code: "charging_off" };

  let api: TakbullApi;
  try {
    api = deps.api ?? (await takbullApiForPlatform(service));
  } catch {
    return { ok: false, code: "not_set_up" };
  }

  const now = deps.now ?? (() => new Date());
  const today = studioDate(now());
  let query = service
    .from("studio_subscriptions")
    .select(`tenant_id, founder, free_until, next_charge_on, failed_attempts, card_saved_at, last_failed_at, cancel_at_period_end, ${PLAN_AFTER_CHARGE_COLUMNS}`)
    .not("card_token_enc", "is", null);
  if (opts.tenantId) query = query.eq("tenant_id", opts.tenantId);
  else query = query.lte("next_charge_on", today);
  const { data: subs, error } = await query;
  if (error) throw error;

  let documentType: number | undefined | null = null;
  const studios: StudioOutcome[] = [];
  for (const sub of (subs ?? []) as DueSubscription[]) {
    const reason = skipReason(sub, today, opts.force === true && !!opts.tenantId, opts.owedOnly === true);
    if (reason) {
      studios.push({ tenantId: sub.tenant_id, result: "skipped", reason });
      continue;
    }
    if (documentType === null) {
      const s = await api.getDocumentSettings().catch(() => ({ DefaultDocumentType: undefined }));
      documentType = Number(s.DefaultDocumentType) > 0 ? Number(s.DefaultDocumentType) : undefined;
    }
    studios.push(await chargeStudio(service, api, sub, { now, documentType, notifyDeclined: deps.notifyDeclined }));
  }
  return { ok: true, studios };
}

async function chargeStudio(
  service: SupabaseClient,
  api: TakbullApi,
  sub: DueSubscription,
  ctx: { now: () => Date; documentType?: number; notifyDeclined?: Deps["notifyDeclined"] },
): Promise<StudioOutcome> {
  const tenantId = sub.tenant_id;
  // The plan as it stands after this payment: a waiting switch takes effect, and a joining price
  // whose launch-offer months are over gives way to the normal price (one rule, with the payment notice).
  const plan = planAfterCharge(sub, sub.next_charge_on as string);
  const interval: PlanInterval = plan.interval;
  const switched = plan.switched;
  const period = monthOfDay(sub.next_charge_on as string);
  // Never a second overdue period: back from a pause, the next charge is a period after today.
  const next = nextChargeAfterPayment(plan.next, studioDate(ctx.now()), interval);
  const stamp = () => ctx.now().toISOString();

  const { data: attempts } = await service
    .from("platform_payments")
    .select("attempt, status, error_code, created_at")
    .eq("tenant_id", tenantId)
    .eq("period_month", period);
  const rows = (attempts ?? []) as Array<{ attempt: number; status: string; error_code: string | null; created_at: string | null }>;
  if (rows.some((r) => r.status === "succeeded")) {
    // Paid already (for example on the "Pay" page): just move on to the next period.
    await service
      .from("studio_subscriptions")
      .update({ next_charge_on: next, paid_through: next, failed_attempts: 0, last_failed_at: null, ...switched, updated_at: stamp() })
      .eq("tenant_id", tenantId);
    return { tenantId, result: "skipped", reason: "already_paid" };
  }
  // A charge with no answer yet blocks the month (it may have gone through), and so does one
  // started in the last hour (another run). An "Add a card" page left unpaid does not.
  const hourAgo = ctx.now().getTime() - 3_600_000;
  const blocking = rows.some((r) =>
    r.status === "pending" && (r.error_code === "no_answer" || r.error_code === UNCLEAR_STATUS || (r.created_at != null && Date.parse(r.created_at) > hourAgo))
  );
  if (blocking) return { tenantId, result: "skipped", reason: "pending" };

  const { data: token } = await service.rpc("get_studio_card_token", { p_tenant_id: tenantId });
  if (typeof token !== "string" || !token) return { tenantId, result: "skipped", reason: "no_card" };

  const amountAgorot = planPaymentAgorot(interval, { overrideAgorot: plan.overrideAgorot });
  const attempt = rows.reduce((max, r) => Math.max(max, Number(r.attempt) || 0), 0) + 1;
  // The unique (studio, month, attempt) key: a run that overlaps this one can't claim it too.
  const { data: inserted, error: insertError } = await service
    .from("platform_payments")
    .insert({
      tenant_id: tenantId,
      period_month: period,
      period_start: sub.next_charge_on,
      billing_interval: interval,
      attempt,
      amount_agorot: amountAgorot,
      live_price: isLivePrice(amountAgorot),
      status: "pending",
    })
    .select("id")
    .single();
  if (insertError || !inserted?.id) return { tenantId, result: "skipped", reason: "claimed" };
  const paymentId = inserted.id as string;

  const { payer, language } = await loadStudioPayer(service, tenantId);
  const request = buildPlatformTokenCharge({
    paymentId,
    amountAgorot,
    interval,
    language,
    payer,
    documentType: ctx.documentType,
    ipnUrl: platformBillingIpnUrl(),
    token,
  });

  let answer: Awaited<ReturnType<TakbullApi["chargeToken"]>>;
  try {
    answer = await api.chargeToken(request);
  } catch (err) {
    const message = (err instanceof Error ? err.message : "Takbull error").slice(0, 300);
    const details = err instanceof TakbullApiError ? err.details : null;
    if (details?.code != null) return await declined(String(details.code), message);
    if (details?.httpStatus && details.httpStatus < 500 && details.httpStatus !== 429) {
      // Takbull refused the request itself: nothing was charged, and the card is not to blame.
      await service
        .from("platform_payments")
        .update({ status: "failed", error_code: `http_${details.httpStatus}`, error_message: message, updated_at: stamp() })
        .eq("id", paymentId);
      // Not a card try, but it uses a new card's one extra try, so a refusal isn't repeated every morning.
      const { error: tryError } = await service
        .from("studio_subscriptions")
        .update({ last_failed_at: stamp(), updated_at: stamp() })
        .eq("tenant_id", tenantId);
      if (tryError) console.error("platform billing: refused try not recorded", tenantId, tryError.message);
      return { tenantId, result: "error", paymentId, period, message };
    }
    // No answer: the charge may or may not have happened. Keep it pending so it isn't repeated.
    await service
      .from("platform_payments")
      .update({ error_code: "no_answer", error_message: message, updated_at: stamp() })
      .eq("id", paymentId);
    return { tenantId, result: "unclear", paymentId, period, message };
  }

  const orderStatus = Number(answer.orderStatus);
  const orderId = (answer as { orderId?: number | string }).orderId;
  const orderRef = orderId != null ? String(orderId) : null;
  const outcome = takbullTokenOutcome(answer);
  if (outcome !== "paid") {
    if (FAILED_ORDER_STATUSES.has(orderStatus)) {
      return await declined(`order_${orderStatus}`, answer.internalDescription ?? "declined");
    }
    // Bug repeat-charge-paid-on-any-status (27 Dec 2026): only Takbull's "completed" (3) is paid.
    // Anything else may still go through, so it stays pending: never marked paid, never charged again.
    const message = `order status ${answer.orderStatus ?? "none"}`;
    await service
      .from("platform_payments")
      .update({ takbull_order_ref: orderRef, error_code: UNCLEAR_STATUS, error_message: message, updated_at: stamp() })
      .eq("id", paymentId);
    return { tenantId, result: "unclear", paymentId, period, message };
  }

  // Bug repeat-charge-no-receipt (27 Dec 2026): keep Takbull's receipt, as the first payment does.
  // The transaction number comes with the payment notice a minute later (processSavedChargeIpn).
  const documentId = answer.documentId != null ? String(answer.documentId) : null;
  await settleSavedPlanCharge(service, {
    paymentId,
    tenantId,
    periodStart: sub.next_charge_on as string,
    amountAgorot,
    plan,
    orderRef,
    documentId,
    nowIso: stamp(),
  });
  return { tenantId, result: "succeeded", paymentId, period };

  async function declined(code: string, message: string): Promise<StudioOutcome> {
    await service
      .from("platform_payments")
      .update({ status: "failed", error_code: code.slice(0, 40), error_message: message.slice(0, 300), updated_at: stamp() })
      .eq("id", paymentId);
    const failed = (Number(sub.failed_attempts) || 0) + 1;
    const { error: tryError } = await service
      .from("studio_subscriptions")
      .update({ failed_attempts: failed, last_failed_at: stamp(), updated_at: stamp() })
      .eq("tenant_id", tenantId);
    // Not recorded means tomorrow tries again: logged for OpalSwift to look (the run carries on).
    if (tryError) console.error("platform billing: declined try not recorded", tenantId, tryError.message);
    const nextTryOn = nextAttemptOn({ next_charge_on: sub.next_charge_on, failed_attempts: failed });
    if (ctx.notifyDeclined) {
      await ctx.notifyDeclined({ tenantId, amountAgorot, nextTryOn, dueOn: sub.next_charge_on }).catch((e) => {
        console.error("platform billing: decline email not sent", e instanceof Error ? e.message : e);
      });
    }
    return { tenantId, result: "declined", paymentId, period, nextTryOn };
  }
}

/**
 * Pure: the decline email, in the admin's language. Kind, and never a threat (owner, 31 Dec 2026:
 * "a studio that did pay and then started declining give them a friendly email to reach out if
 * they need help"). The last one gives the dates of the gentle pause steps (PAUSE_STEP_DAYS).
 */
export function declineEmail(input: { language: Language; studioName: string; amountAgorot: number; nextTryOn: string | null; dueOn?: string | null; settingsUrl: string }) {
  const amount = `₪${(input.amountAgorot / 100).toFixed(2).replace(/\.00$/, "")}`;
  const date = input.nextTryOn ? input.nextTryOn.split("-").reverse().join("/") : null;
  const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] as string);
  const t = copyIn(input.language);
  const subject = t("platform.declined.subject");
  const day = (iso: string) => formatDate(iso, localeFor(input.language), { timeZone: STUDIO_TIME_ZONE });
  const stoppedAt = !date && input.dueOn ? stoppedPayingAt({ trialEndsAt: null, planEndedOn: lastPlanTryDay(input.dueOn) }) : null;
  const steps = stoppedAt === null ? null : pauseStepStarts(stoppedAt);
  const lines = [
    t("platform.declined.line", { studio: input.studioName, amount }),
    date
      ? t("platform.declined.retry", { date })
      : steps
        ? t("platform.declined.no_retry", { newWork: day(steps.newWork), admin: day(steps.admin), close: day(steps.bookings) })
        : t("platform.declined.no_retry_card"),
    t("platform.declined.site_works"),
  ];
  return { subject, html: emailHtml(lines.map(esc), input.settingsUrl, t("platform.declined.button"), directionOf(input.language)) };
}

function emailHtml(lines: string[], url: string, button: string, dir: "rtl" | "ltr"): string {
  const href = url.replace(/"/g, "&quot;");
  return `<!doctype html><html dir="${dir}"><body style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#1f2937">`
    + lines.map((l) => `<p>${l}</p>`).join("")
    + `<p><a href="${href}" style="display:inline-block;padding:10px 16px;background:#111827;color:#ffffff;text-decoration:none;border-radius:6px">${button}</a></p>`
    + `</body></html>`;
}
