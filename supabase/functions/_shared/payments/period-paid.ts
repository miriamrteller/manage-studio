import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import { mustRead } from "../edge-runtime/must-read.ts";
import { ACCOUNTANT_EXPORT_STATUSES } from "../email-dist/vatPeriodSummary.js";

/**
 * Paying a month (or the whole term) in parts (owner, 17 Dec 2026). Each class payment says
 * which month it pays (payments.paid_for_period) and what that month cost when it was recorded
 * (payments.period_due_minor); a month is paid once its payments add up to what it cost.
 * Kept free of email / React imports so it is testable in isolation.
 */

/** YYYY-MM, or 'term' for the whole term paid up front. */
export const PERIOD_PATTERN = /^([0-9]{4}-[0-9]{2}|term)$/;

export interface PeriodPaid {
  /** What has been paid towards the month. A refund settles its part: it isn't owed again. */
  paidMinor: number;
  /** What the month cost, as the first payment for it recorded; null when none yet. */
  dueMinor: number | null;
  /** The first payment's kind, so a later part is recorded the same way. */
  chargeType: "initial" | "renewal" | null;
}

export async function periodPaid(
  service: SupabaseClient,
  engagementId: string,
  period: string,
): Promise<PeriodPaid> {
  // Every payment where money moved, refunded or not (bug, 31 Dec 2026): reading only 'succeeded'
  // dropped a month payment once part of it was given back, so the month looked unpaid and the
  // whole price was asked again. A refund settles its part (coordinator for the owner, 31 Dec
  // 2026): the amount paid still covers the month, so nothing is chased again. Same rule as the
  // enrolment_month_balances view. A failed read stops: "nothing paid" would ask for it all.
  const data = mustRead(
    await service
      .from("payments")
      .select("total_amount_minor, refund_amount_minor, period_due_minor, charge_type, created_at")
      .eq("engagement_id", engagementId)
      .eq("paid_for_period", period)
      .in("status", ACCOUNTANT_EXPORT_STATUSES),
    "what is already paid for the month",
  );
  const rows = ((data ?? []) as Array<{
    total_amount_minor: number;
    refund_amount_minor: number | null;
    period_due_minor: number | null;
    charge_type: string;
    created_at?: string;
  }>).filter((r) => r.charge_type === "initial" || r.charge_type === "renewal");
  rows.sort((a, b) => String(a.created_at ?? "").localeCompare(String(b.created_at ?? "")));
  const paidMinor = rows.reduce((sum, r) => sum + (Number(r.total_amount_minor) || 0), 0);
  const dues = rows.map((r) => r.period_due_minor).filter((d): d is number => typeof d === "number");
  return {
    paidMinor,
    dueMinor: dues.length > 0 ? Math.max(...dues) : null,
    chargeType: (rows[0]?.charge_type as "initial" | "renewal" | undefined) ?? null,
  };
}

/** Pure: what is left of a month after the payments so far and this one. */
export function leftAfter(dueMinor: number, paidSoFarMinor: number, thisPaymentMinor: number): number {
  return Math.max(0, dueMinor - paidSoFarMinor - thisPaymentMinor);
}

export function manualRenewalRef(scheduleId: string, period: string): string {
  return `manual_renewal_${scheduleId}_${period}`;
}
