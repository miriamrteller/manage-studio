import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import { mustRead } from "../edge-runtime/must-read.ts";
import { manualRenewalRef } from "./period-paid.ts";
import { ACCOUNTANT_EXPORT_STATUSES } from "../email-dist/vatPeriodSummary.js";

/** The monthly plan as the nightly run loads it. */
interface DuePlan {
  id: string;
  tenant_id: string;
  engagement_id: string;
  next_billing_date?: string | null;
}

/** The month (YYYY-MM) the plan is on, the one it would charge; null when unknown. */
export async function dueMonthOf(service: SupabaseClient, schedule: DuePlan): Promise<string | null> {
  const date = schedule.next_billing_date ??
    (mustRead(
      await service.from("billing_schedules").select("next_billing_date").eq("id", schedule.id).maybeSingle(),
      "the plan's due date",
    ) as { next_billing_date?: string | null } | null)?.next_billing_date;
  return typeof date === "string" && /^\d{4}-\d{2}/.test(date) ? date.slice(0, 7) : null;
}

/**
 * True when the month the plan stands on is already paid (by card, a card link or by hand) and only
 * moving the plan on had failed. Finishes that now, so the month is never charged again.
 */
export async function finishPaidMonth(service: SupabaseClient, schedule: DuePlan, month: string): Promise<boolean> {
  const paid = mustRead(
    await service
      .from("payments")
      .select("id, engagement_id, charge_type, provider, provider_payment_ref, status")
      .eq("engagement_id", schedule.engagement_id)
      .eq("charge_type", "renewal")
      // Every payment where money moved (bug, 31 Dec 2026): a month paid and then partly or fully
      // refunded is still paid, since a refund settles its part; reading only 'succeeded' charged it again.
      .in("status", ACCOUNTANT_EXPORT_STATUSES)
      .order("created_at", { ascending: false })
      .limit(200),
    "months already paid",
  ) ?? [];
  let payment = paid.find((p) => p.provider_payment_ref === manualRenewalRef(schedule.id, month));
  const byTakbull = paid.filter((p) => p.provider === "takbull").map((p) => p.id as string);
  if (!payment && byTakbull.length > 0) {
    const orders = mustRead(
      await service.from("takbull_orders").select("payment_id").in("payment_id", byTakbull).eq("paid_for_period", month).limit(200),
      "months already paid by card",
    ) ?? [];
    payment = paid.find((p) => orders.some((o) => o.payment_id === p.id));
  }
  if (!payment) return false;

  // Already refunded, in part or in full: only move the plan on. A "payment confirmed" email or a
  // new receipt after the money went back would be wrong.
  if (payment.status !== "succeeded") {
    const { advanceBillingSchedule } = await import("./advance-billing-schedule.ts");
    await advanceBillingSchedule(service, schedule.id, new Date(), { paidForPeriod: month });
    return true;
  }

  const { finalisePayment } = await import("./finalise-payment.ts");
  await finalisePayment(service, {
    tenantId: schedule.tenant_id,
    paymentRow: { id: payment.id as string, engagement_id: schedule.engagement_id, charge_type: "renewal" },
    engagementId: schedule.engagement_id,
    chargeType: "renewal",
    billingScheduleId: schedule.id,
    paidForPeriod: month,
    // Takbull issues the document with the charge.
    skipDocumentEnqueue: payment.provider === "takbull",
  });
  return true;
}
