import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import { formatCurrency, formatDate, localeFor } from "./email-dist/format.js";
import { resolveOfferingPrice } from "./email-dist/pricing.js";
import { loadEnrolmentFirstPayment } from "./payments/enrolment-first-payment.ts";
import type { Language } from "./email-dist/i18n/languages.js";
import { copy } from "./email-dist/i18n/copy.js";
import { currencyOf } from "./email-dist/currency.js";

export interface EnrolmentPaymentEmailDetails {
  className: string;
  studentName: string;
  amountOutstandingFormatted: string;
  amountMinor: number;
  currency: string;
  dueDate: string;
  description: string;
  intro: string;
  ctaButton: string;
  /** The email's subject: "Complete enrolment" for a class, "Pay for your booking" for a booking. */
  subject: string;
}

export function buildAdminCompletionLinkEmailCopy(input: {
  language: Language;
  studentName: string;
  className: string;
  dueDate: string;
  /** A booking (appointment), not a class place: the client is asked to pay, not to enrol. */
  booking?: boolean;
}): Pick<EnrolmentPaymentEmailDetails, "intro" | "ctaButton" | "description" | "dueDate" | "subject"> {
  const { language, studentName, className, dueDate } = input;
  const words = input.booking ? "booking_link" : "enrolment_link";
  return {
    intro: copy(language, `${words}.intro`, { student: studentName, cls: className }),
    ctaButton: copy(language, `${words}.button`),
    subject: copy(language, `${words}.subject`, { cls: className }),
    description: `${studentName} — ${className}`,
    dueDate,
  };
}

export async function resolveEnrolmentPaymentEmailDetails(
  service: SupabaseClient,
  input: {
    tenantId: string;
    offeringId: string;
    /** The enrolment, so its automatic class discount is in the amount. */
    engagementId?: string;
    studentName: string;
    language: Language;
    linkExpiresAt?: Date;
  },
): Promise<EnrolmentPaymentEmailDetails | null> {
  const [{ data: offering }, { data: tenant }] = await Promise.all([
    service
      .from("offerings")
      .select("name, price_minor, currency, offering_type")
      .eq("id", input.offeringId)
      .eq("tenant_id", input.tenantId)
      .single(),
    service
      .from("tenants")
      .select("currency, language_default")
      .eq("id", input.tenantId)
      .single(),
  ]);

  if (!offering || !tenant) return null;

  const classPriceMinor = offering.price_minor as number;
  const amountMinor = input.engagementId
    ? (await loadEnrolmentFirstPayment(service, input.engagementId, classPriceMinor)).amountMinor
    : classPriceMinor;
  const pricing = resolveOfferingPrice({ price_minor: amountMinor });

  const currency = currencyOf(offering.currency, tenant.currency);
  const locale = localeFor(input.language);
  const linkExpiresAt = input.linkExpiresAt ?? new Date(Date.now() + 7 * 24 * 3600 * 1000);
  const dueDate = formatDate(linkExpiresAt.toISOString(), locale);
  const className = (offering.name as string) ?? "Class";
  const copy = buildAdminCompletionLinkEmailCopy({
    language: input.language,
    studentName: input.studentName,
    className,
    dueDate,
    booking: offering.offering_type === "appointment",
  });

  return {
    className,
    studentName: input.studentName,
    amountOutstandingFormatted: formatCurrency(pricing.totalMinor, currency, locale),
    amountMinor: pricing.totalMinor,
    currency,
    ...copy,
  };
}
