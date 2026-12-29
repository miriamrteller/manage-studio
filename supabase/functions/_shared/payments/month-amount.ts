import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import {
  dueMonth,
  engagementDiscountFromRow,
  pickMonthAmount,
  type EngagementDiscountRow,
  type MonthAmount,
} from "../email-dist/classCharge.js";
import { loadEngagementDiscount } from "./class-discount.ts";
import { mustRead } from "../edge-runtime/must-read.ts";

/** What a monthly schedule owes for the month it is collecting now. */
export async function resolveDueMonthAmount(
  service: SupabaseClient,
  params: { scheduleId: string; classPriceMinor: number },
): Promise<MonthAmount> {
  const schedule = mustRead(
    await service
      .from("billing_schedules")
      .select("next_billing_date")
      .eq("id", params.scheduleId)
      .maybeSingle(),
    "the monthly plan",
  );
  if (!schedule) return pickMonthAmount({ classPriceMinor: params.classPriceMinor, studentAmountMinor: null });
  return resolveMonthAmount(service, { ...params, period: dueMonth(schedule.next_billing_date as string) });
}

/**
 * What one month costs. Throws when a price can't be read (DatabaseFailedError): taking a failed read
 * for "no own price, no discount" would ask for the full class price.
 */
export async function resolveMonthAmount(
  service: SupabaseClient,
  params: {
    scheduleId: string;
    period: string;
    classPriceMinor: number;
    /** The schedule's enrolment, when the caller already read its discount columns. */
    discountRow?: EngagementDiscountRow;
  },
): Promise<MonthAmount> {
  const [scheduleRead, oneOffRead] = await Promise.all([
    service
      .from("billing_schedules")
      .select("amount_minor, amount_note, engagement_id")
      .eq("id", params.scheduleId)
      .maybeSingle(),
    service
      .from("billing_month_adjustments")
      .select("amount_minor, note")
      .eq("billing_schedule_id", params.scheduleId)
      .eq("period", params.period)
      .eq("kind", "one_off")
      .maybeSingle(),
  ]);
  const schedule = mustRead(scheduleRead, "the monthly plan");
  const oneOff = mustRead(oneOffRead, "this month's own amount");
  // The automatic class discount only matters when the class price is used.
  const engagementId = (schedule?.engagement_id as string | null | undefined) ?? null;
  const classDiscountMinor = params.discountRow
    ? engagementDiscountFromRow(params.discountRow).discountMinor
    : engagementId
    ? (await loadEngagementDiscount(service, engagementId)).discountMinor
    : 0;
  return pickMonthAmount({
    classPriceMinor: params.classPriceMinor,
    studentAmountMinor: (schedule?.amount_minor as number | null | undefined) ?? null,
    studentNote: (schedule?.amount_note as string | null | undefined) ?? null,
    oneOff: (oneOff as { amount_minor: number; note: string | null } | null) ?? null,
    classDiscountMinor,
  });
}
