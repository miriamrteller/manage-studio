import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import { bookingBalanceLabel, bookingRestMinor } from "../email-dist/packageBooking.js";
import { currencyOf } from "../email-dist/currency.js";
import { studioDate } from "../email-dist/studioTime.js";
import { resolveEmailLanguage } from "../resolve-email-language.ts";

/**
 * Deposit at booking (owner, 22 Dec 2026, step 3): once the deposit for a booking is paid, the
 * rest becomes a payment due on the day of the booking, in the same payments-due list quotes
 * use (job_payment_requests), so reminders, Owed, Record a payment and receipts just work.
 *
 * Runs for every first payment (all providers, pay-direct and Record a payment go through
 * finalise-payment). Does nothing unless less than the booking's price was paid: a deposit online,
 * or part of the price recorded by hand, on any package (with or without a deposit at booking). Safe to run twice: a booking gets one balance, ever (one the
 * studio later cancels is not made again).
 */
export async function ensureBookingBalance(
  service: SupabaseClient,
  params: { tenantId: string; engagementId: string; paymentId: string },
): Promise<void> {
  const { data: engagement } = await service
    .from("engagements")
    .select("id, tenant_id, person_id, offering_id, status, booked_starts_at, discount_minor, first_discount_minor, discount_lines, own_monthly_minor")
    .eq("id", params.engagementId)
    .maybeSingle();
  if (!engagement?.booked_starts_at || engagement.tenant_id !== params.tenantId) return;
  // A cancelled booking owes nothing more (a retry must not bring its rest back).
  if (engagement.status === "cancelled" || engagement.status === "withdrawn") return;

  const { data: offering } = await service
    .from("offerings")
    .select("name, price_minor, currency, offering_type, booking_deposit, deposit_percent")
    .eq("id", engagement.offering_id)
    .maybeSingle();
  // Bookings only: a class's first month paid in part stays a month part (enrolment_month_balances).
  if (!offering || offering.offering_type !== "appointment") return;
  // A project has its quote's deposit and balance already.
  const { data: job } = await service
    .from("job_details")
    .select("engagement_id")
    .eq("engagement_id", params.engagementId)
    .maybeSingle();
  if (job) return;

  const { data: payment } = await service
    .from("payments")
    .select("total_amount_minor")
    .eq("id", params.paymentId)
    .maybeSingle();
  const paidMinor = Number(payment?.total_amount_minor ?? 0);
  // The booking's price after its discounts and any coupon (kept on the engagement), less what
  // was paid: a coupon is never owed again in the rest.
  const { totalMinor, restMinor } = bookingRestMinor({
    priceMinor: offering.price_minor as number,
    discountRow: engagement,
    hasBookedTime: true,
    paidMinor,
  });
  if (restMinor <= 0) return;

  const { data: existing } = await service
    .from("job_payment_requests")
    .select("id")
    .eq("engagement_id", params.engagementId)
    .is("created_by", null)
    .limit(1);
  if (existing && existing.length > 0) return;

  const { data: tenant } = await service
    .from("tenants")
    .select("currency, language_default")
    .eq("id", params.tenantId)
    .maybeSingle();
  const language = await resolveEmailLanguage(service, {
    tenantId: params.tenantId,
    personId: engagement.person_id as string,
    tenantDefault: (tenant?.language_default as string | null) ?? null,
  });

  const { error } = await service.from("job_payment_requests").insert({
    tenant_id: params.tenantId,
    engagement_id: params.engagementId,
    label: bookingBalanceLabel(language, (offering.name as string | null) ?? ""),
    amount_minor: restMinor,
    currency: currencyOf(offering.currency as string | null, (tenant?.currency as string | null) ?? null),
    due_date: studioDate(new Date(engagement.booked_starts_at as string)),
    status: "pending",
  });
  if (error) throw error;

  await service.from("audit_log").insert({
    tenant_id: params.tenantId,
    action: "booking_balance_created",
    entity_type: "engagement",
    entity_id: params.engagementId,
    after_state: { payment_id: params.paymentId, total_minor: totalMinor, paid_minor: paidMinor, balance_minor: restMinor },
  });
}

/**
 * The rest could not be saved: the deposit must never read as the full price paid, so the
 * studio's history gets a row saying what is still owed. Never throws.
 */
export async function recordBookingBalanceFailure(
  service: SupabaseClient,
  params: { tenantId: string; engagementId: string; paymentId: string; message: string },
): Promise<void> {
  try {
    await service.from("audit_log").insert({
      tenant_id: params.tenantId,
      action: "booking_balance_failed",
      entity_type: "engagement",
      entity_id: params.engagementId,
      after_state: {
        payment_id: params.paymentId,
        error: params.message.slice(0, 500),
        note: "Deposit paid, but the rest could not be added to Owed. Ask the client for the rest.",
      },
    });
  } catch (err) {
    console.error("[booking-balance] could not record the failure:", err instanceof Error ? err.message : err);
  }
}

/** How far back the daily retry looks for a rest that could not be saved. */
export const BOOKING_BALANCE_RETRY_DAYS = 30;

/**
 * Puts right a rest that could not be saved when the deposit was paid: the daily payment
 * reminders run tries every recent booking_balance_failed again, so it still reaches Owed to
 * you and gets its reminders. ensureBookingBalance is safe to run twice, so a booking that
 * already has its rest is left as it is. Never throws.
 */
export async function retryFailedBookingBalances(
  service: SupabaseClient,
  now: Date = new Date(),
): Promise<{ tried: number; failed: number }> {
  const since = new Date(now.getTime() - BOOKING_BALANCE_RETRY_DAYS * 86_400_000).toISOString();
  const { data: rows, error } = await service
    .from("audit_log")
    .select("tenant_id, entity_id, after_state")
    .eq("action", "booking_balance_failed")
    .gte("created_at", since)
    .limit(200);
  if (error) {
    console.error("[booking-balance] retry list:", error.message);
    return { tried: 0, failed: 0 };
  }
  const seen = new Set<string>();
  let tried = 0;
  let failed = 0;
  for (const row of rows ?? []) {
    const engagementId = row.entity_id as string | null;
    const paymentId = (row.after_state as { payment_id?: unknown } | null)?.payment_id;
    if (!engagementId || typeof paymentId !== "string" || seen.has(engagementId)) continue;
    seen.add(engagementId);
    tried += 1;
    try {
      await ensureBookingBalance(service, { tenantId: row.tenant_id as string, engagementId, paymentId });
    } catch (err) {
      failed += 1;
      console.error("[booking-balance] retry failed:", err instanceof Error ? err.message : err, { engagementId });
    }
  }
  return { tried, failed };
}
