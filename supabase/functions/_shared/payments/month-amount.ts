import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import { pickMonthAmount, type MonthAmount } from "../email-dist/classCharge.js";
import { loadEngagementDiscount } from "./class-discount.ts";

export async function resolveMonthAmount(
  service: SupabaseClient,
  params: { scheduleId: string; period: string; classPriceMinor: number },
): Promise<MonthAmount> {
  const [{ data: schedule }, { data: oneOff }] = await Promise.all([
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
  // The automatic class discount only matters when the class price is used.
  const engagementId = (schedule?.engagement_id as string | null | undefined) ?? null;
  const classDiscountMinor = engagementId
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
