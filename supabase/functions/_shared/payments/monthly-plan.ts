import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import { DatabaseFailedError, mustRead } from "../edge-runtime/must-read.ts";
import { reportEdgeError } from "../monitoring.ts";
import { termMonthlyPayment } from "../email-dist/classCharge.js";
import { firstClassMonth } from "../email-dist/monthlyFees.js";
import { studioMonth } from "../email-dist/studioTime.js";
import { loadEngagementDiscount } from "./class-discount.ts";
import { monthAfter, savedTermPrice, termAmountNote } from "./term-price.ts";

type PlanFor = { tenantId: string; engagementId: string };

/** Another notice of the same payment made it a moment ago (one plan per enrolment): that's fine. */
function mustSave(error: { message: string; code?: string } | null): void {
  if (error && error.code !== "23505") throw new DatabaseFailedError("the monthly plan", error.message, "save");
}

/** Makes the monthly plan of a paid enrolment, once. Throws when anything can't be read or saved. */
async function ensureMonthlyPlan(service: SupabaseClient, params: PlanFor, now: Date): Promise<void> {
  const { tenantId, engagementId } = params;
  const existing = mustRead(
    await service.from("billing_schedules").select("id").eq("engagement_id", engagementId).maybeSingle(),
    "the monthly plan",
  );
  if (existing) return;

  const enrolment = mustRead(
    await service.from("engagements").select("status, offering_id, own_monthly_minor, billing_account_id, season:seasons(start_date)").eq("id", engagementId).maybeSingle(),
    "the enrolment",
  );
  const billingAccountId = enrolment?.billing_account_id as string | null | undefined;
  if (!enrolment || !billingAccountId) return;
  // Left since they paid (the nightly retry can come later): nothing more to charge.
  if (enrolment.status === "cancelled" || enrolment.status === "withdrawn") return;

  const offeringRow = mustRead(
    await service.from("offerings").select("billing_mode, day_of_week").eq("id", enrolment.offering_id).maybeSingle(),
    "the class",
  );
  if (offeringRow?.billing_mode !== "recurring") return;

  // Term pricing: the whole term paid up front needs no monthly plan; monthly payments are the
  // term's equal payments, one per month with a class, and stop after the last one.
  const term = await savedTermPrice(service, engagementId);
  if (term) {
    if (term.plan === "upfront" || term.months.length < 2) return;
    const discount = await loadEngagementDiscount(service, engagementId);
    const { error } = await service.from("billing_schedules").insert({
      tenant_id: tenantId,
      engagement_id: engagementId,
      billing_account_id: billingAccountId,
      next_billing_date: monthAfter(term.months[0]),
      last_period: term.months[term.months.length - 1],
      amount_minor: termMonthlyPayment(term.monthlyMinor, discount),
      amount_note: termAmountNote(term),
      status: "active",
    });
    mustSave(error);
    return;
  }

  // The month after the one it was paid in, by the studio's clock: just after midnight on the 1st
  // is still last month in UTC. Paid before the classes start, it pays their first month (as term
  // prices do), so nobody is charged or reminded for a month they have paid.
  const paidMonth = studioMonth(now);
  const termStart = (enrolment.season as unknown as { start_date: string | null } | null)?.start_date;
  const firstMonth = termStart ? firstClassMonth(termStart, offeringRow.day_of_week as number | null) : paidMonth;
  const nextBillingDate = monthAfter(firstMonth > paidMonth ? firstMonth : paidMonth);

  const { error } = await service.from("billing_schedules").insert({
    tenant_id: tenantId,
    engagement_id: engagementId,
    billing_account_id: billingAccountId,
    next_billing_date: nextBillingDate,
    // The client's own price a month, when the studio set one; else the class price applies.
    ...(enrolment.own_monthly_minor ? { amount_minor: enrolment.own_monthly_minor, amount_note: "Own price a month" } : {}),
    status: "active",
  });
  mustSave(error);
}

const NOT_MADE = "monthly_plan_not_made";

/**
 * After a first payment: the plan its later months are charged by. Never throws, so it is never in
 * the way of the payment that came in, and never guesses a price it couldn't read. Tried twice;
 * then it is reported and kept in audit_log, and the nightly run makes it (retryMonthlyPlans).
 */
export async function makeMonthlyPlan(service: SupabaseClient, params: PlanFor, now: Date = new Date()): Promise<void> {
  let failure: unknown = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      return await ensureMonthlyPlan(service, params, now);
    } catch (err) {
      failure = err;
    }
  }
  const reason = failure instanceof Error ? failure.message : "Unknown error";
  console.error("[monthly-plan] not made:", params.engagementId, reason);
  await reportEdgeError(failure, "monthly-plan", { engagement_id: params.engagementId });
  const { error } = await service.from("audit_log").insert({
    tenant_id: params.tenantId,
    action: NOT_MADE,
    entity_type: "engagement",
    entity_id: params.engagementId,
    after_state: { reason: reason.slice(0, 500) },
  });
  if (error) console.error("[monthly-plan] could not record it:", error.message);
}

/** How far back the nightly run looks for plans that could not be made. */
export const MONTHLY_PLAN_RETRY_DAYS = 30;

/**
 * Makes the plans that couldn't be made when their first payment came in, dated from that day. Safe
 * to run every night: an enrolment that has its plan is left as it is. Never throws.
 */
export async function retryMonthlyPlans(service: SupabaseClient, now: Date = new Date()): Promise<{ tried: number; failed: number }> {
  const since = new Date(now.getTime() - MONTHLY_PLAN_RETRY_DAYS * 86_400_000).toISOString();
  const { data: rows, error } = await service
    .from("audit_log")
    .select("tenant_id, entity_id, created_at")
    .eq("action", NOT_MADE)
    .gte("created_at", since)
    .order("created_at", { ascending: true })
    .limit(200);
  if (error) {
    console.error("[monthly-plan] retry list:", error.message);
    return { tried: 0, failed: 0 };
  }
  const seen = new Set<string>();
  let failed = 0;
  for (const row of rows ?? []) {
    const engagementId = row.entity_id as string | null;
    if (!engagementId || seen.has(engagementId)) continue;
    seen.add(engagementId);
    try {
      await ensureMonthlyPlan(service, { tenantId: row.tenant_id as string, engagementId }, new Date(row.created_at as string));
    } catch (err) {
      failed += 1;
      console.error("[monthly-plan] retry failed:", engagementId, err instanceof Error ? err.message : err);
      await reportEdgeError(err, "monthly-plan", { engagement_id: engagementId, step: "nightly_retry" });
    }
  }
  return { tried: seen.size, failed };
}
