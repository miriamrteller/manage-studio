import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import { type BookingRefund, refundBooking } from "./payments/refund-booking.ts";
import { REFUNDABLE_PAYMENT_STATUSES } from "./payments/refund-payment.ts";
import { resolveEnrolmentNotificationRecipient, resolveTenantAdminNotificationEmails } from "./enrolment-recipient.ts";
import { sendLoggedAnnouncement } from "./logged-announcement.ts";
import { TENANT_SENDER_COLUMNS } from "./notification-from.ts";
import { resolveEmailLanguage } from "./resolve-email-language.ts";
import { bookingWhen, latePaymentClientEmail, latePaymentStudioEmail } from "./booking-change.ts";
import { tenantBaseUrl } from "./tenant-url.ts";
import { formatCurrency } from "./email-dist/format.js";
import { currencyOf } from "./email-dist/currency.js";
import { type Language, languageOf } from "./email-dist/i18n/languages.js";
import { packageNameIn } from "./email-dist/bookingTexts.js";

/**
 * A client paid for a time that was let go and taken by someone else before the payment came
 * through (packages with "If they don't pay in time, let the time go"). The money goes back by
 * itself, the client gets an email with a link to pick another time, and the studio gets a note.
 */
export async function returnLatePayment(
  service: SupabaseClient,
  params: { tenantId: string; engagementId: string },
): Promise<void> {
  // A failed read is never "nothing to do": it throws, and nothing is given back or sent.
  const { data: engagement, error: engErr } = await service
    .from("engagements")
    .select("id, person_id, offering_id, booked_starts_at, booked_ends_at, status, cancellation_reason")
    .eq("id", params.engagementId)
    .eq("tenant_id", params.tenantId)
    .maybeSingle();
  if (engErr) throw new Error(`Could not read the paid booking: ${engErr.message}`);
  if (!engagement?.booked_starts_at) return;
  // Only a booking whose time really went: one that was kept or brought back is never refunded.
  if (
    engagement.status !== "cancelled" ||
    !["unpaid_released", "slot_taken_on_payment"].includes(engagement.cancellation_reason as string)
  ) return;
  const { data: offering, error: offErr } = await service
    .from("offerings")
    .select("name, booking_texts, release_unpaid")
    .eq("id", engagement.offering_id)
    .maybeSingle();
  if (offErr) throw new Error(`Could not read the paid booking's package: ${offErr.message}`);
  // A package that keeps unpaid times: nothing goes back by itself (the studio decides), so the
  // studio is told clearly that the payment was kept and the booking not confirmed.
  const letsTimeGo = offering?.release_unpaid === true;

  const { data: tenant, error: tenantErr } = await service
    .from("tenants")
    .select(`id, name, currency, language_default, primary_color, accent_color, ${TENANT_SENDER_COLUMNS}`)
    .eq("id", params.tenantId)
    .single();
  if (tenantErr || !tenant) throw new Error(`Could not read the studio: ${tenantErr?.message ?? "not found"}`);

  const refund = letsTimeGo
    ? await refundBooking(service, { ...params, reason: "Paid after the time was let go" })
    : await keptPayment(service, params);
  const amountMinor = refund.refundedMinor + refund.leftForStudioMinor;
  if (amountMinor <= 0) return;
  const row = tenant as unknown as Record<string, unknown> & { subdomain: string; custom_domain?: string | null };
  const pkg = { name: (offering?.name as string | null) ?? "", booking_texts: offering?.booking_texts };
  const starts = engagement.booked_starts_at as string;
  const ends = engagement.booked_ends_at as string;
  const money = (language: Language) => formatCurrency(amountMinor, currencyOf(refund.currency, row.currency as string | null), language);
  const returned = refund.leftForStudioMinor === 0;
  // Asked before, or the provider's answer was unclear: it may already have gone back.
  const checking = refund.uncertainMinor > 0;

  const recipient = await resolveEnrolmentNotificationRecipient(service, params.tenantId, engagement.person_id as string);
  // When nothing went back by itself the client hears from the studio, which decides what to offer.
  if (letsTimeGo && recipient?.email) {
    const lang = await resolveEmailLanguage(service, {
      tenantId: params.tenantId,
      personId: recipient.personId,
      tenantDefault: row.language_default as string | null,
    });
    const email = latePaymentClientEmail({
      lang,
      clientName: recipient.name,
      service: packageNameIn(pkg, lang),
      studio: row.name as string,
      when: bookingWhen(starts, ends, lang),
      amount: money(lang),
      returned,
      checking,
      bookUrl: `${tenantBaseUrl(row)}/book`,
    });
    await sendLoggedAnnouncement(service, {
      tenant: row,
      tenantId: params.tenantId,
      to: recipient.email,
      personId: recipient.personId,
      key: `late_payment_returned:${params.engagementId}`,
      templateName: "booking_late_payment",
      subject: email.subject,
      body: email.body,
      language: lang,
      variables: { engagement_id: params.engagementId },
    });
  }

  const studioLang = languageOf(row.language_default as string | null, "he");
  const note = latePaymentStudioEmail({
    lang: studioLang,
    clientName: recipient?.name ?? null,
    service: packageNameIn(pkg, studioLang),
    when: bookingWhen(starts, ends, studioLang),
    amount: money(studioLang),
    returned,
    checking,
    kept: !letsTimeGo,
  });
  for (const to of await resolveTenantAdminNotificationEmails(service, params.tenantId)) {
    await sendLoggedAnnouncement(service, {
      tenant: row,
      tenantId: params.tenantId,
      to,
      personId: null,
      key: `${letsTimeGo ? "late_payment_returned_studio" : "late_payment_kept_studio"}:${params.engagementId}:${to}`,
      templateName: "booking_late_payment_studio",
      subject: note.subject,
      body: note.body,
    });
  }
}

/** What was paid for a booking and is still held: kept for the studio to decide on. */
async function keptPayment(
  service: SupabaseClient,
  params: { tenantId: string; engagementId: string },
): Promise<BookingRefund> {
  // ok(no-limit): one booking's own payments, a few at most; every one must count.
  const { data, error } = await service
    .from("payments")
    .select("total_amount_minor, refund_amount_minor, currency")
    .eq("tenant_id", params.tenantId)
    .eq("engagement_id", params.engagementId)
    .in("status", [...REFUNDABLE_PAYMENT_STATUSES])
    .neq("charge_type", "refund");
  if (error) throw new Error(`Could not read what was paid: ${error.message}`);
  const out: BookingRefund = { refundedMinor: 0, currency: null, leftForStudioMinor: 0, uncertainMinor: 0 };
  for (const row of data ?? []) {
    out.leftForStudioMinor += Math.max(0, Number(row.total_amount_minor ?? 0) - Number(row.refund_amount_minor ?? 0));
    out.currency = (row.currency as string | null) ?? out.currency;
  }
  return out;
}

/**
 * A late payment's refund or notice could not be finished: saved, and tried again by the daily
 * payment reminders run (retryFailedLatePayments). Never throws.
 */
export async function recordLatePaymentFailure(
  service: SupabaseClient,
  params: { tenantId: string; engagementId: string; message: string },
): Promise<void> {
  try {
    const { error } = await service.from("audit_log").insert({
      tenant_id: params.tenantId,
      action: "late_payment_return_failed",
      entity_type: "engagement",
      entity_id: params.engagementId,
      after_state: { error: params.message.slice(0, 500) },
    });
    if (error) console.error("[late-payment] could not record the failure:", error.message, params.engagementId);
  } catch (err) {
    console.error("[late-payment] could not record the failure:", err instanceof Error ? err.message : err);
  }
}

/** How far back the daily retry looks for a late payment that could not be sorted out. */
export const LATE_PAYMENT_RETRY_DAYS = 30;

/** Read in pages, so no late payment is ever left out of the daily retry. */
const RETRY_PAGE = 500;

/**
 * The late payments to look at again: every one whose refund or notice failed, and every paid
 * booking whose time was taken (the note finalise writes before it asks for the money to go
 * back), so one is never lost because a notice stopped half way or the failure could not be
 * saved. Throws when it can't look: money is never taken as "nothing to do".
 */
async function latePaymentsToCheck(service: SupabaseClient, since: string): Promise<Array<{ tenantId: string; engagementId: string }>> {
  const found = new Map<string, { tenantId: string; engagementId: string }>();
  const lists = [
    { action: "late_payment_return_failed", reasons: null },
    { action: "payment_activation_skipped", reasons: ["slot_taken", "time_passed"] },
  ];
  for (const list of lists) {
    for (let from = 0; ; from += RETRY_PAGE) {
      let query = service
        .from("audit_log")
        .select("id, tenant_id, entity_id")
        .eq("action", list.action)
        .gte("created_at", since);
      if (list.reasons) query = query.in("after_state->>reason", list.reasons);
      const { data, error } = await query.order("id").range(from, from + RETRY_PAGE - 1);
      if (error) throw new Error(`Could not list the late payments to check: ${error.message}`);
      for (const row of data ?? []) {
        const engagementId = row.entity_id as string | null;
        if (engagementId) found.set(engagementId, { tenantId: row.tenant_id as string, engagementId });
      }
      if ((data ?? []).length < RETRY_PAGE) break;
    }
  }
  return [...found.values()];
}

/**
 * Tries every recent late payment again. Safe to run again and at the same time as
 * anything else: refundBooking claims each payment before its provider is asked, so a payment is
 * never given back twice, and one whose earlier try was unclear is never asked again (the studio is
 * told to check). Every email has its own key. A booking that was kept or brought back is left
 * alone (returnLatePayment's own check). Throws only when it can't read the list.
 */
export async function retryFailedLatePayments(
  service: SupabaseClient,
  now: Date = new Date(),
): Promise<{ tried: number; failed: number }> {
  const since = new Date(now.getTime() - LATE_PAYMENT_RETRY_DAYS * 86_400_000).toISOString();
  const rows = await latePaymentsToCheck(service, since);
  let tried = 0;
  let failed = 0;
  for (const { tenantId, engagementId } of rows) {
    tried += 1;
    try {
      await returnLatePayment(service, { tenantId, engagementId });
    } catch (err) {
      failed += 1;
      console.error("[late-payment] retry failed:", err instanceof Error ? err.message : err, { engagementId });
    }
  }
  return { tried, failed };
}
