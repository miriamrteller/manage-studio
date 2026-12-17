import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import { enrolmentFirstPaymentMinor, enrolmentMonthlyMinor } from "../email-dist/enrolmentPrice.js";

/**
 * What an enrolment costs, for emails and reminders, from the ONE calculator every screen uses
 * (packages/shared enrolmentPrice; owner, 17 Dec 2026). Without an enrolment: the class price.
 */
export async function enrolmentAmounts(
  service: SupabaseClient,
  engagementId: string | null | undefined,
  classPriceMinor: number,
): Promise<{ firstMinor: number; monthlyMinor: number }> {
  if (!engagementId) return { firstMinor: classPriceMinor, monthlyMinor: classPriceMinor };
  const [{ data: row }, { data: schedule }] = await Promise.all([
    service
      .from("engagements")
      .select("term_price, own_monthly_minor, discount_minor, first_discount_minor, discount_lines")
      .eq("id", engagementId)
      .maybeSingle(),
    service.from("billing_schedules").select("amount_minor").eq("engagement_id", engagementId).maybeSingle(),
  ]);
  const priced = (row ?? {}) as Parameters<typeof enrolmentFirstPaymentMinor>[0];
  const scheduleMinor = (schedule?.amount_minor as number | null | undefined) ?? null;
  return {
    firstMinor: enrolmentFirstPaymentMinor(priced, classPriceMinor) ?? classPriceMinor,
    // The monthly plan's own amount when it has one (set from the same calculator).
    monthlyMinor: scheduleMinor && scheduleMinor > 0 ? scheduleMinor : (enrolmentMonthlyMinor(priced, classPriceMinor) ?? classPriceMinor),
  };
}
