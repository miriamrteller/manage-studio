import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import {
  enrolmentFirstPayment,
  type EngagementDiscountRow,
  type EnrolmentFirstPayment,
} from "../email-dist/classCharge.js";
import { parseTermPriceSnapshot } from "../email-dist/termPricing.js";
import { loadTermPrice } from "./term-price.ts";
import { mustRead } from "../edge-runtime/must-read.ts";

/** The enrolment's own discount and price columns this reads. */
export const FIRST_PAYMENT_COLUMNS =
  "discount_minor, first_discount_minor, discount_lines, term_price, own_monthly_minor";

/** An enrolment row that already holds FIRST_PAYMENT_COLUMNS. */
export type FirstPaymentRow = EngagementDiscountRow & { term_price?: unknown };

/**
 * The first payment of an enrolment as the family will be asked for it: the plan
 * they picked, or monthly payments when they have not picked one yet.
 * `row`: the enrolment, when the caller has already read FIRST_PAYMENT_COLUMNS, so it is not read twice.
 */
export async function loadEnrolmentFirstPayment(
  service: SupabaseClient,
  engagementId: string,
  classPriceMinor: number,
  row?: FirstPaymentRow,
): Promise<EnrolmentFirstPayment> {
  const engagement = row ?? (await readFirstPaymentRow(service, engagementId));
  const term = parseTermPriceSnapshot(engagement?.term_price) ?? (await monthlyTermPrice(service, engagementId));
  return enrolmentFirstPayment({
    classPriceMinor,
    term,
    discountRow: engagement,
  });
}

async function readFirstPaymentRow(service: SupabaseClient, engagementId: string): Promise<FirstPaymentRow | null> {
  const data = mustRead(
    await service.from("engagements").select(FIRST_PAYMENT_COLUMNS).eq("id", engagementId).maybeSingle(),
    "the enrolment's price",
  );
  return data as FirstPaymentRow | null;
}

async function monthlyTermPrice(service: SupabaseClient, engagementId: string) {
  const loaded = await loadTermPrice(service, engagementId);
  return loaded ? { ...loaded.price, plan: "monthly" as const } : null;
}

