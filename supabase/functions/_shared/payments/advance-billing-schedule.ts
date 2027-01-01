import { DatabaseFailedError } from "../edge-runtime/must-read.ts";
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";

/**
 * Advance billing schedule after successful renewal payment (Jerusalem month anchor).
 * It moves on one month only while the month paid for (YYYY-MM) is still the one due, so a retry
 * never moves it twice. The month is always given (the payment's own, see finalise-payment.ts):
 * never today's date, which in UTC is still the old month for the first hours of the 1st in Israel (#1388).
 */
export async function advanceBillingSchedule(
  service: SupabaseClient,
  billingScheduleId: string,
  paidAt: Date = new Date(),
  options: { paidForPeriod: string },
): Promise<void> {
  const { data: schedule, error } = await service
    .from("billing_schedules")
    .select("id, next_billing_date, engagement_id, last_period")
    .eq("id", billingScheduleId)
    .single();

  if (error && error.code !== "PGRST116") throw new DatabaseFailedError("the monthly plan", error.message);
  if (!schedule) {
    throw new Error(`Billing schedule not found: ${billingScheduleId}`);
  }

  const nextBillingDate = schedule.next_billing_date as string;
  if (!/^\d{4}-\d{2}$/.test(options.paidForPeriod ?? "")) {
    throw new Error("advanceBillingSchedule needs the month the payment is for");
  }
  if (nextBillingDate.slice(0, 7) !== options.paidForPeriod) return;

  const current = new Date(`${nextBillingDate}T12:00:00+03:00`);
  current.setMonth(current.getMonth() + 1);
  const nextDate = current.toISOString().slice(0, 10);

  // Term pricing: after the term's last monthly payment the plan is complete.
  const lastPeriod = (schedule.last_period as string | null) ?? null;
  const completed = lastPeriod !== null && nextDate.slice(0, 7) > lastPeriod;

  const { error: saveError } = await service
    .from("billing_schedules")
    .update({
      ...(completed ? { status: "completed" } : {}),
      next_billing_date: nextDate,
      next_attempt_at: null,
      attempt_count: 0,
      last_error: null,
      last_attempt_at: paidAt.toISOString(),
    })
    .eq("id", billingScheduleId)
    .eq("next_billing_date", nextBillingDate);
  if (saveError) throw new DatabaseFailedError("the plan's next month", saveError.message, "save");
}
