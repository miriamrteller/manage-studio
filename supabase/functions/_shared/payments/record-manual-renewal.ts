import { payerReferenceFor, type ManualPaymentMethod } from "../email-dist/paymentMethods.js";
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import { resolveMonthAmount } from "./month-amount.ts";
import { leftAfter, manualRenewalRef, periodPaid } from "./period-paid.ts";
export { manualRenewalRef } from "./period-paid.ts";
import { planMonth } from "./plan-month.ts";
import type { FinalisePaymentParams } from "./types.ts";
import { currencyOf } from "../email-dist/currency.js";
import { receiptEmailColumns, type ReceiptEmailsInput } from "./receipt-emails.ts";
import { isRequestKeyClash, requestKeyColumn } from "./record-request-key.ts";

/**
 * A monthly fee paid at the studio (cash or bank transfer) for an ACTIVE enrolment, recorded
 * by an admin. It pays the month the enrolment's monthly plan is due for (plan-month.ts), as a renewal payment linked to that schedule, and moves the
 * schedule on one month once the month is paid in full. Paying part of a month (owner, 17 Dec
 * 2026) keeps the payment and leaves the schedule on that month, so what is left stays owed;
 * the payment that completes the month moves it on. Recording again after that pays the next
 * month, so paying ahead works; the payment completing a month is unique per schedule and month.
 *
 * Kept free of email / React imports (finalise is passed in) so it is testable in isolation.
 */
export interface ManualRenewalInput {
  tenantId: string;
  engagement: {
    id: string;
    person_id: string;
    offering_id: string;
    billing_account_id: string | null;
  };
  method: ManualPaymentMethod;
  /** PayPal only: the reference the studio typed. */
  reference?: string;
  /** 'other' only: the studio's own way ("Zelle"), read from the studio's ways. */
  methodName?: string | null;
  amountMinor?: number;
  note?: string;
  /** When the money was received (ISO); defaults to now. */
  paidAt?: string;
  actorUserId: string;
  /** Who is emailed the receipt once it is made. */
  receiptEmails?: ReceiptEmailsInput;
  /** The form's key: the same key again is the same payment (record-request-key.ts). */
  requestKey?: string;
}

export interface ManualRenewalDeps {
  finalise(service: SupabaseClient, params: FinalisePaymentParams): Promise<void>;
  /** Gross offering price in minor units (the same rule as the first payment). */
  priceMinor(offeringPriceMinor: number): number;
}

export type ManualRenewalResult =
  | { ok: true; paymentId: string; period: string; leftMinor: number }
  | { ok: false; status: number; error: string; code: string };

/** Schedules a payment can still be recorded against (cancelled plans are closed). */
const OPEN_SCHEDULE_STATUSES = ["active", "paused", "suspended"];

/** Plain English for the payment description (the receipt line uses the studio's own wording). */
const MANUAL_METHOD_TEXT: Record<ManualRenewalInput["method"], string> = {
  cash: "cash",
  bank_transfer: "bank transfer",
  bit: "Bit / PayBox",
  paypal: "PayPal",
  other: "other way",
};

export async function recordManualRenewal(
  service: SupabaseClient,
  input: ManualRenewalInput,
  deps: ManualRenewalDeps,
): Promise<ManualRenewalResult> {
  const { data: schedule } = await service
    .from("billing_schedules")
    .select("id, tenant_id, billing_account_id, next_billing_date, last_attempt_at, status")
    .eq("engagement_id", input.engagement.id)
    .maybeSingle();

  if (!schedule || schedule.tenant_id !== input.tenantId ||
    !OPEN_SCHEDULE_STATUSES.includes(schedule.status as string)) {
    return {
      ok: false,
      status: 409,
      code: "no_monthly_plan",
      error: "This enrolment has no monthly plan to record a payment for",
    };
  }

  const billingAccountId = (schedule.billing_account_id as string | null) ??
    input.engagement.billing_account_id;
  if (!billingAccountId) {
    return { ok: false, status: 400, code: "no_billing_account", error: "Engagement missing billing account" };
  }

  const [{ data: offering }, { data: tenant }, { data: person }] = await Promise.all([
    service.from("offerings").select("price_minor, currency").eq("id", input.engagement.offering_id).single(),
    service.from("tenants").select("currency").eq("id", input.tenantId).single(),
    service.from("people").select("account_id").eq("id", input.engagement.person_id).single(),
  ]);
  if (!offering || !tenant) {
    return { ok: false, status: 404, code: "not_found", error: "Offering or tenant not found" };
  }

  const period = await planMonth(service, schedule as { next_billing_date: string; last_attempt_at?: string | null }, input.engagement.offering_id);
  const classPriceMinor = deps.priceMinor(offering.price_minor as number);
  // The month's amount (one-off, else the student's own, else the class price); the admin may
  // still type what was actually paid.
  const monthAmount = await resolveMonthAmount(service, {
    scheduleId: schedule.id as string,
    period,
    classPriceMinor,
  });
  // Paid in parts: what is already in for this month counts, and the prefill is what is left.
  const soFar = await periodPaid(service, input.engagement.id, period);
  const dueMinor = soFar.dueMinor ?? monthAmount.amountMinor;
  const stillDue = Math.max(0, dueMinor - soFar.paidMinor);
  const totalMinor = input.amountMinor ?? (stillDue > 0 ? stillDue : monthAmount.amountMinor);
  const leftMinor = leftAfter(dueMinor, soFar.paidMinor, totalMinor);
  const completesMonth = leftMinor === 0;

  const { data: paymentRow, error: insertError } = await service
    .from("payments")
    .insert({
      tenant_id: input.tenantId,
      account_id: person?.account_id ?? null,
      person_id: input.engagement.person_id,
      offering_id: input.engagement.offering_id,
      engagement_id: input.engagement.id,
      billing_account_id: billingAccountId,
      charge_type: "renewal",
      provider: "manual",
      // The payment that completes the month is unique per month; a part has its own reference.
      provider_payment_ref: completesMonth
        ? manualRenewalRef(schedule.id as string, period)
        : `${manualRenewalRef(schedule.id as string, period)}_part_${Date.now()}`,
      paid_for_period: period,
      period_due_minor: dueMinor,
      payment_method: input.method,
      payer_reference: payerReferenceFor(input.method, input.reference),
      payment_method_name: input.methodName ?? null,
      pretax_amount_minor: 0,
      vat_rate: 0,
      vat_amount_minor: 0,
      total_amount_minor: totalMinor,
      currency: currencyOf(offering.currency, tenant.currency),
      status: "succeeded",
      paid_at: input.paidAt ?? new Date().toISOString(),
      description: input.note ??
        [
          `Monthly fee ${period}, ${MANUAL_METHOD_TEXT[input.method]}`,
          monthAmount.source === "one_off" ? monthAmount.note : null,
        ].filter(Boolean).join(" — "),
      created_by: input.actorUserId,
      approved_by: input.actorUserId,
      ...receiptEmailColumns(input.receiptEmails ?? {}),
      ...requestKeyColumn(input.requestKey),
    })
    .select("id, engagement_id, charge_type")
    .single();

  if (insertError || !paymentRow) {
    if (isRequestKeyClash(insertError)) {
      return { ok: false, status: 409, code: "already_recorded", error: "Already recorded" };
    }
    if ((insertError as { code?: string } | null)?.code === "23505") {
      return {
        ok: false,
        status: 409,
        code: "month_already_recorded",
        error: `A payment is already recorded for ${period}`,
      };
    }
    return { ok: false, status: 500, code: "insert_failed", error: insertError?.message ?? "Insert failed" };
  }

  await service.from("audit_log").insert({
    tenant_id: input.tenantId,
    action: "manual_renewal_recorded",
    entity_type: "payment",
    entity_id: paymentRow.id,
    actor_id: input.actorUserId,
    after_state: {
      engagement_id: input.engagement.id,
      billing_schedule_id: schedule.id,
      period,
      method: input.method,
      amount_minor: totalMinor,
      class_price_minor: classPriceMinor,
      month_amount_minor: monthAmount.amountMinor,
      month_amount_source: monthAmount.source,
      amount_changed: totalMinor !== monthAmount.amountMinor,
      paid_before_minor: soFar.paidMinor,
      left_minor: leftMinor,
    },
  });

  const finalise = () => deps.finalise(service, {
    tenantId: input.tenantId,
    paymentRow: paymentRow as { id: string; engagement_id: string | null; charge_type: string },
    engagementId: input.engagement.id,
    chargeType: "renewal",
    billingScheduleId: schedule.id as string,
    actorUserId: input.actorUserId,
    paidForPeriod: period,
    monthNotYetPaid: !completesMonth,
  });
  // The payment is saved, and pressing again only says so: finish it here. If the second try fails
  // too, the monthly run moves the plan on (finishPaidMonth).
  await finalise().catch(finalise);

  return { ok: true, paymentId: paymentRow.id as string, period, leftMinor };
}
