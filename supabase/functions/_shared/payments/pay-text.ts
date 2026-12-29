import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import { studioPayText, type StudioPayText } from "../email-dist/payText.js";
import { isReleaseIdFor } from "../email-dist/releases.js";
import { studioDate } from "../email-dist/studioTime.js";
import { isEarlyTenant } from "../ideas/flow.ts";

export const PAY_TEXT_RELEASE = "pay_text";

/**
 * What a client reads about paying the studio directly (emails, reminders, the enrolment
 * page): the one rule in packages/shared/src/payText.ts. Before the "pay_text" release
 * reaches the studio, it is exactly what it was: the studio's own words only.
 */
export async function studioPayTextFor(
  service: SupabaseClient,
  tenantId: string,
  today = studioDate(),
): Promise<StudioPayText> {
  const { data: tenant } = await service
    .from("tenants")
    .select("offline_payment_instructions, offline_instructions_choice, early_features, subdomain")
    .eq("id", tenantId)
    .maybeSingle();
  const ownWords = (tenant?.offline_payment_instructions as string | null) ?? null;
  if (!tenant || !isReleaseIdFor(PAY_TEXT_RELEASE, today, isEarlyTenant(tenant))) {
    return { ways: [], ownWords: ownWords?.trim() || null };
  }
  const { data: ways } = await service
    .from("tenant_pay_ways")
    .select("accepts_bit, bit_phone, accepts_bank, bank_details, accepts_cash, cash_instructions, accepts_cheque, cheque_instructions, accepts_own, own_ways")
    .eq("tenant_id", tenantId)
    .maybeSingle();
  return studioPayText({ ownWords, choice: tenant.offline_instructions_choice as string | null, ways });
}
