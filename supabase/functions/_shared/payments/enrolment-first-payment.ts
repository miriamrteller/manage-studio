import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import {
  enrolmentFirstPayment,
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

