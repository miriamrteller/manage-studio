import { studioWordsOf, type StudioWords } from "./email-dist/config/studio-words.js";
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import { formatPaymentMethodDisplay } from "./email-dist/email/format-payment-method.js";
import { formatCurrency, formatDate, localeFor } from "./email-dist/format.js";
import {
  EMAIL_TEMPLATE_NAMES,
  getEmailStrings,
} from "./email-dist/i18n/email.js";
import {
  resolveAdminLinkRecipientEmail,
  resolveEnrolmentNotificationRecipient,
  resolveTenantAdminNotificationEmails,
} from "./enrolment-recipient.ts";
import { resolveEmailLanguage } from "./resolve-email-language.ts";
import { isolateLtr } from "./bidi.ts";
import { STUDIO_TIME_ZONE } from "./email-dist/studioTime.js";
import { languageOf, type Language } from "./email-dist/i18n/languages.js";
import { currencyOf } from "./email-dist/currency.js";
import { ownWordsFor } from "./email-dist/emailTexts.js";
import { bookingAnswerIn, packageNameIn, packageLineIn } from "./email-dist/bookingTexts.js";

export interface AppointmentConfirmationPayload {
  language: Language;
  tenantLanguage: Language;
  schoolName: string;
  recipientEmail: string;
  recipientName: string;
  clientName: string;
  clientEmail: string;
  clientPhone?: string;
  serviceName: string;
  whenFormatted: string;
  tenantWhenFormatted: string;
  location?: string;
  pendingWaiver: boolean;
  signUrl?: string;
  /** 3-day sign-in link to the client's page (client-login.ts). Unset: no button. */
  signInUrl?: string;
  deadlineDate?: string;
  /** Null: nothing was paid (a free code, or a free package). */
  paymentSummary: {
    amountFormatted: string;
    paidOnFormatted: string;
    paymentMethodLabel: string;
  } | null;
  /** The video call, when the package has one. */
  videoLink?: string;
  /** The package's question and what the client picked, in each reader's language. */
  answer?: { question: string; answer: string };
  tenantAnswer?: { question: string; answer: string };
  /** What the studio asks them to have ready. */
  prepare?: string;
  /** The package's name in the studio's language (serviceName is in the client's). */
  tenantServiceName: string;
  /** The booking's own page (change or cancel), when the client has no sign-in button. */
  bookingUrl?: string;
  /** When the booking ends, for how long its page works. */
  endsAt: string;
  tenantAdminEmails: string[];
  /** The studio's own words (emailTexts appointment_confirmation): in place of "Please contact us ...". */
  words?: { message: string; signoff: string };
  /** What the studio calls an appointment (studioWordsOf). */
  studioWords?: StudioWords;
}

export interface BuildAppointmentConfirmationPayloadInput {
  tenantId: string;
  /** Null: confirmed with nothing to pay. */
  paymentId: string | null;
  engagementId: string;
  pendingWaiver: boolean;
  signUrl?: string;
  deadlineDate?: string;
}

function formatAppointmentWhen(
  startsAt: string,
  endsAt: string,
  language: Language,
): string {
  const locale = localeFor(language);
  const start = new Date(startsAt);
  const end = new Date(endsAt);
  const datePart = start.toLocaleDateString(locale, {
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric",
    timeZone: STUDIO_TIME_ZONE,
  });
  const timeOptions: Intl.DateTimeFormatOptions = {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: STUDIO_TIME_ZONE,
    hour12: false,
    hourCycle: "h23",
  };
  const startTime = start.toLocaleTimeString(locale, timeOptions);
  const endTime = end.toLocaleTimeString(locale, timeOptions);
  // The time range always reads start–end, left to right, also in a Hebrew line.
  return `${datePart}, ${isolateLtr(`${startTime}–${endTime}`)}`;
}

function formatDeadline(deadlineDate: string | undefined, language: Language): string | undefined {
  if (!deadlineDate) return undefined;
  const d = new Date(deadlineDate);
  if (Number.isNaN(d.getTime())) return undefined;
  return d.toLocaleDateString(localeFor(language), {
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric",
    timeZone: STUDIO_TIME_ZONE,
  });
}

async function resolvePaymentSummary(
  service: SupabaseClient,
  paymentId: string,
  language: Language,
): Promise<{
  amountFormatted: string;
  paidOnFormatted: string;
  paymentMethodLabel: string;
} | null> {
  const { data: paymentRow } = await service
    .from("payments")
    .select("total_amount_minor, currency, paid_at, payment_method, billing_account_id")
    .eq("id", paymentId)
    .single();

  if (!paymentRow) return null;

  const locale = localeFor(language);
  const templateStrings = getEmailStrings(language, EMAIL_TEMPLATE_NAMES.APPOINTMENT_CONFIRMATION);

  let cardBrand: string | null = null;
  let last4: string | null = null;
  if (paymentRow.payment_method === "card" && paymentRow.billing_account_id) {
    const { data: cardRows } = await service.rpc("get_billing_account_payment_method", {
      p_billing_account_id: paymentRow.billing_account_id as string,
    });
    const defaultCard = (cardRows as Array<{ card_brand?: string; last4?: string; is_default?: boolean }> | null)
      ?.find((row) => row.is_default) ?? (cardRows as Array<{ card_brand?: string; last4?: string }> | null)?.[0];
    cardBrand = defaultCard?.card_brand ?? null;
    last4 = defaultCard?.last4 ?? null;
  }

  const paymentMethodLabel = formatPaymentMethodDisplay({
    method: paymentRow.payment_method as string | null,
    cardBrand,
    last4,
    strings: templateStrings,
  });

  const paidAt = paymentRow.paid_at
    ? formatDate(paymentRow.paid_at as string, locale, {
      weekday: "long",
      year: "numeric",
      month: "long",
      day: "numeric",
    })
    : formatDate(new Date().toISOString(), locale, {
      weekday: "long",
      year: "numeric",
      month: "long",
      day: "numeric",
    });

  return {
    amountFormatted: formatCurrency(
      paymentRow.total_amount_minor as number,
      currencyOf(paymentRow.currency),
      locale,
    ),
    paidOnFormatted: paidAt,
    paymentMethodLabel,
  };
}

export async function buildAppointmentConfirmationPayload(
  service: SupabaseClient,
  input: BuildAppointmentConfirmationPayloadInput,
): Promise<AppointmentConfirmationPayload | null> {
  const { data: engagement } = await service
    .from("engagements")
    .select("person_id, offering_id, booked_starts_at, booked_ends_at, scheduling_hold_id, booking_answer")
    .eq("id", input.engagementId)
    .single();

  if (!engagement?.booked_starts_at || !engagement.booked_ends_at) return null;

  const personId = engagement.person_id as string;
  const offeringId = engagement.offering_id as string;
  const startsAt = engagement.booked_starts_at as string;
  const endsAt = engagement.booked_ends_at as string;

  const language = await resolveEmailLanguage(service, { tenantId: input.tenantId, personId });

  const [
    { data: tenantRow },
    { data: offeringRow },
    { data: studentRow },
    holdResult,
    recipient,
    tenantAdminEmails,
  ] = await Promise.all([
    service.from("tenants").select("name, language_default, email_texts, skin, labels").eq("id", input.tenantId).single(),
    service
      .from("offerings")
      .select("name, location, offering_type, video_link, booking_texts")
      .eq("id", offeringId)
      .single(),
    service.from("people").select("name, email").eq("id", personId).eq("tenant_id", input.tenantId).single(),
    engagement.scheduling_hold_id
      ? service
        .from("scheduling_holds")
        .select("client_name, client_email, client_phone")
        .eq("id", engagement.scheduling_hold_id as string)
        .maybeSingle()
      : Promise.resolve({ data: null }),
    resolveEnrolmentNotificationRecipient(service, input.tenantId, personId),
    resolveTenantAdminNotificationEmails(service, input.tenantId),
  ]);

  const paymentSummary = input.paymentId ? await resolvePaymentSummary(service, input.paymentId, language) : null;

  if (!tenantRow || !offeringRow || (input.paymentId && !paymentSummary)) return null;
  if (offeringRow.offering_type !== "appointment") return null;

  let recipientEmail = recipient?.email ?? null;
  let recipientName = recipient?.name?.trim() || null;

  if (!recipientEmail) {
    recipientEmail = await resolveAdminLinkRecipientEmail(service, input.tenantId, input.engagementId);
    recipientName = recipientName ?? "there";
  }

  const hold = holdResult.data;
  const fallbackEmail = typeof hold?.client_email === "string"
    ? hold.client_email.trim().toLowerCase()
    : typeof studentRow?.email === "string"
      ? studentRow.email.trim().toLowerCase()
      : null;
  const clientEmail = recipientEmail ?? fallbackEmail;

  if (!clientEmail) return null;

  const clientName = (
    (typeof hold?.client_name === "string" && hold.client_name.trim()) ||
    (typeof studentRow?.name === "string" && studentRow.name.trim()) ||
    recipientName ||
    "there"
  );
  const resolvedRecipientName = recipientName ?? clientName;

  const tenantLanguage: Language = languageOf(tenantRow.language_default);
  const locationRaw = typeof offeringRow.location === "string" ? offeringRow.location.trim() : "";
  const pkg = { name: (offeringRow.name as string | null) ?? "", booking_texts: offeringRow.booking_texts };
  const answer = bookingAnswerIn(engagement.booking_answer, language);
  const prepare = packageLineIn(offeringRow.booking_texts, "prepare", language);
  const tenantAnswer = bookingAnswerIn(engagement.booking_answer, tenantLanguage);
  const clientPhoneRaw = typeof hold?.client_phone === "string" ? hold.client_phone.trim() : "";

  return {
    language,
    tenantLanguage,
    words: ownWordsFor((tenantRow as { email_texts?: unknown }).email_texts, "appointment_confirmation", language),
    studioWords: studioWordsOf(tenantRow),
    schoolName: tenantRow.name as string,
    recipientEmail: clientEmail,
    recipientName: resolvedRecipientName,
    clientName,
    clientEmail,
    ...(clientPhoneRaw ? { clientPhone: clientPhoneRaw } : {}),
    serviceName: packageNameIn(pkg, language),
    tenantServiceName: packageNameIn(pkg, tenantLanguage),
    ...(typeof offeringRow.video_link === "string" ? { videoLink: offeringRow.video_link } : {}),
    ...(answer ? { answer } : {}),
    ...(prepare ? { prepare } : {}),
    ...(tenantAnswer ? { tenantAnswer } : {}),
    endsAt,
    whenFormatted: formatAppointmentWhen(startsAt, endsAt, language),
    tenantWhenFormatted: formatAppointmentWhen(startsAt, endsAt, tenantLanguage),
    ...(locationRaw ? { location: locationRaw } : {}),
    pendingWaiver: input.pendingWaiver,
    signUrl: input.signUrl,
    deadlineDate: formatDeadline(input.deadlineDate, language),
    paymentSummary,
    tenantAdminEmails,
  };
}
