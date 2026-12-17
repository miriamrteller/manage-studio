import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import {
  engagementDiscountFromRow,
  type EngagementDiscount,
  type EngagementDiscountRow,
} from "../email-dist/classCharge.js";

export async function loadEngagementDiscount(
  service: SupabaseClient,
  engagementId: string,
): Promise<EngagementDiscount> {
  const { data } = await service
    .from("engagements")
    .select("discount_minor, first_discount_minor, discount_lines")
    .eq("id", engagementId)
    .maybeSingle();
  return engagementDiscountFromRow(data as EngagementDiscountRow | null);
}
