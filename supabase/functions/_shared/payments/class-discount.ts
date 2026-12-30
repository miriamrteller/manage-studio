import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import {
  engagementDiscountFromRow,
  type EngagementDiscount,
  type EngagementDiscountRow,
} from "../email-dist/classCharge.js";
import { mustRead } from "../edge-runtime/must-read.ts";

/** Throws when it can't be read: a discount we couldn't look up is not "no discount". */
export async function loadEngagementDiscount(
  service: SupabaseClient,
  engagementId: string,
): Promise<EngagementDiscount> {
  const data = mustRead(
    await service
      .from("engagements")
      .select("discount_minor, first_discount_minor, discount_lines")
      .eq("id", engagementId)
      .maybeSingle(),
    "the enrolment's discount",
  );
  return engagementDiscountFromRow(data as EngagementDiscountRow | null);
}
