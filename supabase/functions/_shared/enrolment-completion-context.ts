import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import { resolveOfferingPrice } from "./email-dist/pricing.js";
import { enrolmentFirstPayment, hasDiscount } from "./email-dist/classCharge.js";
import { bookingPayment } from "./email-dist/packageBooking.js";
import { studioDate } from "./email-dist/studioTime.js";
import { resolveAllowedTokenRecipientEmails } from "./token-recipient.ts";
import { pickActiveConsentTemplate } from "./studio-legal.ts";
import type { AppointmentCalendarDetails, EnrolmentCompletionContext, TermPriceView } from "./email-dist/checkout.js";
import { bookingAnswerIn, packageNameIn, packageLineIn } from "./email-dist/bookingTexts.js";
import { clientChangeUntil, UNPAID_RELEASED } from "./email-dist/bookingChange.js";
import { BOOKING_CANCELLED_ERROR, BOOKING_LET_GO_ERROR } from "./email-dist/linkStopped.js";
import { loadTermPrice, savedTermPrice } from "./payments/term-price.ts";
import type { TermPriceSnapshot } from "./email-dist/termPricing.js";
import { resolveEnrolmentWaiverGateFromRows } from "./email-dist/enrolmentWaiverGate.js";
import { type Language, languageOf } from "./email-dist/i18n/languages.js";
import { currencyOf } from "./email-dist/currency.js";

interface WaiverTemplateRow {
  id: string;
  version: number;
  name: string;
  content: string;
  /** Language of the text (he / en), or null for the studio's language. */
  language?: Language | null;
}

async function evidenceIsValidForEnrolment(
  service: SupabaseClient,
  tenantId: string,
  evidenceId: string,
  personId: string,
  offeringId: string,
): Promise<boolean> {
  const { data: evidence } = await service
    .from("waiver_evidence")
    .select("id, status, person_id, offering_id, tenant_id")
    .eq("id", evidenceId)
    .maybeSingle();

  return Boolean(
    evidence &&
      evidence.status === "signed" &&
      evidence.tenant_id === tenantId &&
      evidence.person_id === personId &&
      evidence.offering_id === offeringId,
  );
}

export async function loadEnrolmentCompletionContext(
  service: SupabaseClient,
  params: {
    engagementId: string;
    tenantId: string;
    tokenEmail?: string | null;
    useRecentEvidenceFallback: boolean;
    /** The reader's app language: the form is shown in it when the studio has that version. */
    language?: Language | null;
  },
): Promise<
  | { ok: true; context: EnrolmentCompletionContext }
  | { ok: false; error: string; status: number }
> {
  // useRecentEvidenceFallback is accepted but not read: the recent-evidence
  // lookup below always runs when the linked evidence is not valid.
  const { engagementId, tenantId, tokenEmail } = params;

  const { data: engagement, error: engagementError } = await service
    .from("engagements")
    .select("id, tenant_id, person_id, offering_id, status, waiver_evidence_id, booked_starts_at, booked_ends_at, booking_answer, cancellation_reason, scheduling_hold_id, discount_minor, first_discount_minor, discount_lines")
    .eq("id", engagementId)
    .eq("tenant_id", tenantId)
    .single();

  if (engagementError || !engagement) {
    return { ok: false, error: "Engagement not found", status: 404 };
  }

  if (engagement.status === "cancelled" && engagement.cancellation_reason === UNPAID_RELEASED) {
    return { ok: false, error: BOOKING_LET_GO_ERROR, status: 409 };
  }
  if (engagement.status === "cancelled" && engagement.booked_starts_at) {
    return { ok: false, error: BOOKING_CANCELLED_ERROR, status: 409 };
  }
  if (!["pending_payment", "active", "pending_waiver"].includes(engagement.status as string)) {
    return { ok: false, error: "Engagement is not eligible for completion", status: 409 };
  }

  const { data: student } = await service
    .from("people")
    .select("name, email, date_of_birth, account_id")
    .eq("id", engagement.person_id)
    .eq("tenant_id", tenantId)
    .single();

  if (!student) {
    return { ok: false, error: "Student not found", status: 404 };
  }

  if (tokenEmail) {
    const allowedEmails = await resolveAllowedTokenRecipientEmails(service, {
      tenantId,
      engagementId,
      personId: engagement.person_id as string,
    });
    if (!allowedEmails.has(tokenEmail)) {
      return { ok: false, error: "Token email mismatch", status: 401 };
    }
  }

  const { data: offering } = await service
    .from("offerings")
    .select("id, name, currency, price_minor, waiver_required, location, billing_mode, billing_interval, offering_type, booking_deposit, deposit_percent, video_link, booking_texts, release_unpaid")
    .eq("id", engagement.offering_id)
    .eq("tenant_id", tenantId)
    .single();

  if (!offering) {
    return { ok: false, error: "Offering not found", status: 404 };
  }

  const { data: tenant } = await service
    .from("tenants")
    .select("id, currency, name, language_default")
    .eq("id", tenantId)
    .single();

  if (!tenant) {
    return { ok: false, error: "Tenant not found", status: 404 };
  }

  // The studio's own words are shown in the reader's language, else the studio's.
  const language = params.language ?? languageOf(tenant.language_default as string | null, "he");

  // Term pricing: the calculation the family sees, for the plan picked so far (monthly by default).
  let termPrice: TermPriceView | null = null;
  const saved = await savedTermPrice(service, engagement.id as string);
  if (engagement.status === "pending_payment") {
    const loaded = await loadTermPrice(service, engagement.id as string);
    if (loaded) {
      termPrice = termPriceView({ ...loaded.price, plan: saved?.plan ?? "monthly", trialPaymentId: loaded.trialPaymentId });
    }
  } else if (saved) {
    termPrice = termPriceView(saved);
  }
  const { listMinor, discount, amountMinor } = enrolmentFirstPayment({
    classPriceMinor: offering.price_minor as number,
    term: termPrice,
    discountRow: engagement,
  });
  const pricing = resolveOfferingPrice({ price_minor: amountMinor });
  // A booking at a time can take the package's deposit now and the rest on the day.
  const payment = bookingPayment(offering, pricing.totalMinor, Boolean(engagement.booked_starts_at));

  let template: WaiverTemplateRow | null = null;
  if (offering.waiver_required) {
    const activeTemplate = await pickActiveConsentTemplate(
      service,
      tenantId,
      engagement.person_id as string,
      params.language ?? null,
    );
    if (activeTemplate) {
      template = {
        id: activeTemplate.id as string,
        version: activeTemplate.version as number,
        name: activeTemplate.name as string,
        content: activeTemplate.content as string,
        language: activeTemplate.language,
      };
    }
  }

  const linkedEvidenceId = (engagement.waiver_evidence_id as string | null) ?? null;
  let evidenceValidForEnrolment = false;
  if (linkedEvidenceId) {
    evidenceValidForEnrolment = await evidenceIsValidForEnrolment(
      service,
      tenantId,
      linkedEvidenceId,
      engagement.person_id as string,
      engagement.offering_id as string,
    );
  }

  let recentSignedEvidenceId: string | null = null;
  if (offering.waiver_required && !evidenceValidForEnrolment) {
    const { data: recentEvidence } = await service
      .from("waiver_evidence")
      .select("id")
      .eq("tenant_id", tenantId)
      .eq("person_id", engagement.person_id)
      .eq("offering_id", engagement.offering_id)
      .eq("status", "signed")
      .order("signed_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    recentSignedEvidenceId = (recentEvidence?.id as string | undefined) ?? null;
  }

  const gate = resolveEnrolmentWaiverGateFromRows({
    offeringWaiverRequired: Boolean(offering.waiver_required),
    personName: student.name as string,
    personDateOfBirth: (student.date_of_birth as string | null) ?? null,
    engagementEvidenceId: linkedEvidenceId,
    evidenceValidForEnrolment,
    recentSignedEvidenceId,
    template,
  });
  const waiverAlreadySigned = gate.alreadySigned;
  const waiverEvidenceId = gate.evidenceId;

  const isMinorStudent = gate.isMinorStudent;

  const bookedStartsAt = engagement.booked_starts_at as string | null;
  const bookedEndsAt = engagement.booked_ends_at as string | null;
  const appointment = bookedStartsAt && bookedEndsAt
    ? {
      ...(await bookingExtras(service, { tenantId, engagement, offering, language })),
      startsAt: bookedStartsAt,
      endsAt: bookedEndsAt,
      serviceName: packageNameIn({ name: offering.name as string, booking_texts: offering.booking_texts }, language),
      location: (offering.location as string | null) ?? null,
      schoolName: tenant.name as string,
    }
    : null;

  // The latest settled payment, so "Payment successful" can say what was paid and when.
  const { data: paidRow } = await service
    .from("payments")
    .select("total_amount_minor, currency, paid_at, created_at")
    .eq("engagement_id", engagement.id)
    .eq("tenant_id", tenantId)
    .eq("status", "succeeded")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  const paid = paidRow
    ? {
      amountMinor: Number(paidRow.total_amount_minor ?? 0),
      currency: currencyOf(paidRow.currency as string | null, tenant.currency),
      paidAt: ((paidRow.paid_at ?? paidRow.created_at) as string | null) ?? null,
    }
    : null;

  return {
    ok: true,
    context: {
      engagementId: engagement.id as string,
      personId: engagement.person_id as string,
      offeringId: engagement.offering_id as string,
      tenantId,
      status: engagement.status as string,
      alreadyComplete: engagement.status === "active",
      studentName: student.name as string,
      className: packageNameIn({ name: offering.name as string, booking_texts: offering.booking_texts }, language),
      waiverRequired: Boolean(offering.waiver_required && template),
      waiverAlreadySigned,
      waiverEvidenceId,
      template: template as Record<string, unknown> | null,
      isMinorStudent,
      amountMinor: payment.nowMinor,
      ...(payment.laterMinor > 0 && bookedStartsAt
        ? { later: { amountMinor: payment.laterMinor, dueDate: studioDate(new Date(bookedStartsAt)) } }
        : {}),
      ...(hasDiscount(discount)
        ? { listAmountMinor: listMinor, discounts: discount.lines }
        : {}),
      currency: currencyOf(offering.currency, tenant.currency),
      billingMode: (offering.billing_mode as string | null) ?? null,
      billingInterval: (offering.billing_interval as string | null) ?? null,
      appointment,
      termPrice,
      paid,
    },
  };
}

/**
 * What a booking's own page shows besides the time: the video call (only once it is confirmed),
 * what the client picked, until when they can move or cancel, and whether the time is let go.
 */
async function bookingExtras(
  service: SupabaseClient,
  input: {
    tenantId: string;
    engagement: Record<string, unknown>;
    offering: Record<string, unknown>;
    language: Language;
  },
): Promise<Partial<AppointmentCalendarDetails>> {
  const { engagement, offering } = input;
  const confirmed = engagement.status === "active" || engagement.status === "pending_waiver";
  const waiting = engagement.status === "pending_payment";
  const [{ data: settings }, { data: job }, { data: hold }] = await Promise.all([
    service
      .from("tenant_scheduling_settings")
      .select("late_cancel_hours, refund_on_client_cancel")
      .eq("tenant_id", input.tenantId)
      .maybeSingle(),
    // A shoot is changed with the studio, never here.
    service.from("job_details").select("engagement_id").eq("engagement_id", engagement.id).maybeSingle(),
    waiting && offering.release_unpaid === true && engagement.scheduling_hold_id
      ? service.from("scheduling_holds").select("expires_at").eq("id", engagement.scheduling_hold_id).maybeSingle()
      : Promise.resolve({ data: null }),
  ]);
  const video = (offering.video_link as string | null) ?? null;
  return {
    isVideo: video !== null,
    ...(confirmed && video ? { videoLink: video } : {}),
    answer: bookingAnswerIn(engagement.booking_answer, input.language),
    ...(confirmed ? { prepare: packageLineIn(offering.booking_texts, "prepare", input.language) || null } : {}),
    changeUntil: job ? null : clientChangeUntil(engagement.booked_starts_at as string, settings?.late_cancel_hours as number | null),
    refundOnCancel: settings?.refund_on_client_cancel === true,
    ...(hold?.expires_at ? { heldUntil: hold.expires_at as string } : {}),
  };
}

/** The part of a term price snapshot that the family's page shows. */
export function termPriceView(t: TermPriceSnapshot): TermPriceView {
  return {
    classCount: t.classCount,
    listPerClassMinor: t.listPerClassMinor,
    perClassMinor: t.perClassMinor,
    early: t.early,
    sisterPct: t.sisterPct,
    minPerClassMinor: t.minPerClassMinor ?? null,
    atLowestPrice: t.atLowestPrice ?? false,
    termTotalMinor: t.termTotalMinor,
    months: t.months,
    monthlyMinor: t.monthlyMinor,
    upfrontPct: t.upfrontPct,
    upfrontMinor: t.upfrontMinor,
    trialCreditMinor: t.trialCreditMinor,
    firstPaymentMinor: { monthly: t.firstPaymentMinor.monthly, upfront: t.firstPaymentMinor.upfront },
    plan: t.plan,
  };
}

/** Flat response for get-enrolment-completion backward compat */
export function flattenCompletionContext(context: EnrolmentCompletionContext): Record<string, unknown> {
  return {
    engagementId: context.engagementId,
    personId: context.personId,
    offeringId: context.offeringId,
    tenantId: context.tenantId,
    status: context.status,
    alreadyComplete: context.alreadyComplete,
    studentName: context.studentName,
    className: context.className,
    waiverRequired: context.waiverRequired,
    waiverAlreadySigned: context.waiverAlreadySigned,
    waiverEvidenceId: context.waiverEvidenceId,
    template: context.template,
    isMinorStudent: context.isMinorStudent,
    amountMinor: context.amountMinor,
    listAmountMinor: context.listAmountMinor ?? null,
    discounts: context.discounts ?? [],
    currency: context.currency,
    billingMode: context.billingMode ?? null,
    billingInterval: context.billingInterval ?? null,
    appointment: context.appointment ?? null,
    termPrice: context.termPrice ?? null,
    paid: context.paid ?? null,
  };
}
