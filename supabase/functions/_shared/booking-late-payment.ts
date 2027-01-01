import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import { refundBooking } from "./payments/refund-booking.ts";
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
  if (offering?.release_unpaid !== true) return;

  const { data: tenant, error: tenantErr } = await service
    .from("tenants")
    .select(`id, name, currency, language_default, primary_color, accent_color, ${TENANT_SENDER_COLUMNS}`)
    .eq("id", params.tenantId)
    .single();
  if (tenantErr || !tenant) throw new Error(`Could not read the studio: ${tenantErr?.message ?? "not found"}`);

  const refund = await refundBooking(service, { ...params, reason: "Paid after the time was let go" });
  const amountMinor = refund.refundedMinor + refund.leftForStudioMinor;
  if (amountMinor <= 0) return;
  const row = tenant as unknown as Record<string, unknown> & { subdomain: string; custom_domain?: string | null };
  const pkg = { name: (offering.name as string | null) ?? "", booking_texts: offering.booking_texts };
  const starts = engagement.booked_starts_at as string;
  const ends = engagement.booked_ends_at as string;
  const money = (language: Language) => formatCurrency(amountMinor, currencyOf(refund.currency, row.currency as string | null), language);
  const returned = refund.leftForStudioMinor === 0;
  // Asked before, or the provider's answer was unclear: it may already have gone back.
  const checking = refund.uncertainMinor > 0;

  const recipient = await resolveEnrolmentNotificationRecipient(service, params.tenantId, engagement.person_id as string);
  if (recipient?.email) {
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
  });
  for (const to of await resolveTenantAdminNotificationEmails(service, params.tenantId)) {
    await sendLoggedAnnouncement(service, {
      tenant: row,
      tenantId: params.tenantId,
      to,
      personId: null,
      key: `late_payment_returned_studio:${params.engagementId}:${to}`,
      templateName: "booking_late_payment_studio",
      subject: note.subject,
      body: note.body,
    });
  }
}
