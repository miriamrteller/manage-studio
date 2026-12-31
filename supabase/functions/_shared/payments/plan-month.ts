import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import { mustRead } from "../edge-runtime/must-read.ts";
import { firstMonthToPay } from "../email-dist/monthlyFees.js";

type Season = { start_date: string | null };

/** When a class's term starts, from an offering read with `season:seasons(start_date)`. */
export function seasonStartOf(offering: unknown): string | null {
  const season = (offering as { season?: Season | Season[] | null } | null)?.season;
  return (Array.isArray(season) ? season[0] : season)?.start_date ?? null;
}

/**
 * The month (YYYY-MM) a payment recorded now pays: the plan's next one, but never the classes'
 * first month when the first payment already paid it (firstMonthToPay). Recording, Owed to you and
 * the reminders all use the same month.
 */
export async function planMonth(
  service: SupabaseClient,
  schedule: { next_billing_date: string; last_attempt_at?: string | null },
  offeringId: string,
): Promise<string> {
  const offering = schedule.last_attempt_at ? null : mustRead(
    await service.from("offerings").select("season:seasons(start_date)").eq("id", offeringId).maybeSingle(),
    "the class's term",
  );
  return firstMonthToPay({ ...schedule, season_start: seasonStartOf(offering) });
}
