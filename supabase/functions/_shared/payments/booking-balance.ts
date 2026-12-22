import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import { enrolmentFirstPayment } from "../email-dist/classCharge.js";
import { resolveOfferingPrice } from "../email-dist/pricing.js";
import { bookingBalanceLabel, bookingPayment } from "../email-dist/packageBooking.js";
import { currencyOf } from "../email-dist/currency.js";
import { studioDate } from "../email-dist/studioTime.js";
import { resolveEmailLanguage } from "../resolve-email-language.ts";

/**
 * Deposit at booking (owner, 22 Dec 2026, step 3): once the deposit for a booking is paid, the
 * rest becomes a payment due on the day of the booking, in the same payments-due list quotes
 * use (job_payment_requests), so reminders, Owed, Record a payment and receipts just work.
 *
 * Runs for every first payment (all providers, pay-direct and Record a payment go through
 * finalise-payment). Does nothing unless the package takes a deposit at booking and less than
 * the booking's price was paid. Safe to run twice: a booking gets one balance.
 */
export async function ensureBookingBalance(
  service: SupabaseClient,
  params: { tenantId: string; engagementId: string; paymentId: string },
): Promise<void> {
  const { data: engagement } = await service
    .from("engagements")
    .select("id, tenant_id, person_id, offering_id, booked_starts_at, discount_minor, first_discount_minor, discount_lines, own_monthly_minor")
    .eq("id", params.engagementId)
    .maybeSingle();
  if (!engagement?.booked_starts_at || engagement.tenant_id !== params.tenantId) return;

  const { data: offering } = await service
    .from("offerings")
    .select("name, price_minor, currency, offering_type, booking_deposit, deposit_percent")
    .eq("id", engagement.offering_id)
    .maybeSingle();
  if (!offering || offering.booking_deposit !== true) return;
  // A project has its quote's deposit and balance already.
  const { data: job } = await service
    .from("job_details")
    .select("engagement_id")
    .eq("engagement_id", params.engagementId)
    .maybeSingle();
  if (job) return;

  const first = enrolmentFirstPayment({
    classPriceMinor: offering.price_minor as number,
    term: null,
    discountRow: engagement,
  });
  const totalMinor = resolveOfferingPrice({ price_minor: first.amountMinor }).totalMinor;
  if (bookingPayment(offering, totalMinor).laterMinor <= 0) return;

  const { data: payment } = await service
    .from("payments")
    .select("total_amount_minor")
    .eq("id", params.paymentId)
    .maybeSingle();
  const paidMinor = Number(payment?.total_amount_minor ?? 0);
  const restMinor = totalMinor - paidMinor;
  if (!(paidMinor > 0) || restMinor <= 0) return;

  const { data: existing } = await service
    .from("job_payment_requests")
    .select("id")
    .eq("engagement_id", params.engagementId)
    .is("created_by", null)
    .neq("status", "cancelled")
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
