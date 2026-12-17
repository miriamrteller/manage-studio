import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import {
  enrolmentFirstPayment,
  savedEnrolmentMonthlyPayment,
  type EngagementDiscountRow,
  type EnrolmentFirstPayment,
} from "../email-dist/classCharge.js";
import { parseTermPriceSnapshot } from "../email-dist/termPricing.js";
import { loadTermPrice } from "./term-price.ts";

/**
 * The first payment of an enrolment as the family will be asked for it: the plan
 * they picked, or monthly payments when they have not picked one yet.
 */
export async function loadEnrolmentFirstPayment(
  service: SupabaseClient,
  engagementId: string,
  classPriceMinor: number,
): Promise<EnrolmentFirstPayment> {
  const { data: engagement } = await service
    .from("engagements")
    .select("discount_minor, first_discount_minor, discount_lines, term_price, own_monthly_minor")
    .eq("id", engagementId)
    .maybeSingle();
  const term = parseTermPriceSnapshot(engagement?.term_price) ?? (await monthlyTermPrice(service, engagementId));
  return enrolmentFirstPayment({
    classPriceMinor,
    term,
    discountRow: engagement as EngagementDiscountRow | null,
  });
}

async function monthlyTermPrice(service: SupabaseClient, engagementId: string) {
  const loaded = await loadTermPrice(service, engagementId);
  return loaded ? { ...loaded.price, plan: "monthly" as const } : null;
}

/**
 * One month of an enrolment's monthly plan (a missed monthly payment, say): the plan's own
 * amount when it has one, else the month from what is saved on the enrolment (the client's own
 * price a month, the term's monthly payment, or the class price less its discount).
 */
export async function loadEnrolmentMonthPayment(
  service: SupabaseClient,
  engagementId: string,
  classPriceMinor: number,
): Promise<number> {
  const [{ data: engagement }, { data: schedule }] = await Promise.all([
    service
      .from("engagements")
      .select("discount_minor, first_discount_minor, discount_lines, term_price, own_monthly_minor")
      .eq("id", engagementId)
      .maybeSingle(),
    service.from("billing_schedules").select("amount_minor").eq("engagement_id", engagementId).maybeSingle(),
  ]);
  const scheduleMinor = (schedule?.amount_minor as number | null | undefined) ?? null;
  if (scheduleMinor !== null && scheduleMinor > 0) return scheduleMinor;
  return savedEnrolmentMonthlyPayment(
    (engagement ?? {}) as EngagementDiscountRow & { term_price?: unknown; own_monthly_minor?: unknown },
    classPriceMinor,
  );
}
