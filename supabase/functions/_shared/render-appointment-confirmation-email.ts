import { deriveEmailBrand } from "./email-dist/email/brand.js";
import {
  EMAIL_TEMPLATE_NAMES,
  getEmailStrings,
  interpolateTemplate,
} from "./email-dist/i18n/email.js";
import type { AppointmentConfirmationPayload } from "./build-appointment-confirmation-payload.ts";
import { isHttpLink, linkButtonHtml, signInBlockHtml } from "./sign-in-email-block.ts";
import { isolate } from "./bidi.ts";
import { copy } from "./email-dist/i18n/copy.js";
import { directionOf, languageOf, type Language } from "./email-dist/i18n/languages.js";

function str(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** Long words and links wrap instead of running off a phone screen. */
const WRAP = "overflow-wrap:anywhere;word-wrap:break-word;word-break:break-word;";

function detailRow(label: string, value: string | undefined): string {
  if (!value) return "";
  return `<tr><td style="padding:8px 12px;color:#6b7280;white-space:nowrap;vertical-align:top;">${escapeHtml(label)}</td>`
    + `<td style="padding:8px 12px;color:#1f2937;${WRAP}">${escapeHtml(isolate(value))}</td></tr>`;
}

/** A row whose label is the studio's own question: it may be long, so it wraps. */
function answerRow(answer: { question: string; answer: string } | undefined): string {
  if (!answer) return "";
  return `<tr><td style="padding:8px 12px;color:#6b7280;vertical-align:top;${WRAP}">${escapeHtml(isolate(answer.question))}</td>`
    + `<td style="padding:8px 12px;color:#1f2937;${WRAP}">${escapeHtml(isolate(answer.answer))}</td></tr>`;
}

type PaymentSummary = AppointmentConfirmationPayload["paymentSummary"];

/** The payment part; empty when nothing was paid. */
function paymentPart(strings: Record<string, unknown>, summary: PaymentSummary): string {
  if (!summary) return "";
  return [
    detailRow(str(strings.amount_paid_label) ?? "Amount paid", summary.amountFormatted),
    detailRow(str(strings.paid_on_label) ?? "Paid on", summary.paidOnFormatted),
    detailRow(str(strings.payment_method_label) ?? "Payment method", summary.paymentMethodLabel),
  ].join("");
}

function renderDetailsTable(rows: string): string {
  if (!rows) return "";
  return `<table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;border-collapse:collapse;margin:16px 0;">${rows}</table>`;
}

function renderShell(params: {
  language: Language;
  schoolName: string;
  greeting: string;
  headline: string;
  detailsHeading: string;
  detailsRows: string;
  paymentHeading?: string;
  paymentRows?: string;
  waiverBlock?: string;
  /** The video call button and what to have ready, straight under the details. */
  videoBlock?: string;
  signInBlock?: string;
  footerNote?: string;
  primaryColor: string;
}): string {
  const dir = directionOf(params.language);
  const align = params.language === "he" ? "right" : "left";

  return `<!DOCTYPE html><html dir="${dir}" lang="${params.language}"><body style="margin:0;padding:24px;background:#f3f4f6;font-family:Arial,sans-serif;">
<div style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:8px;padding:24px;text-align:${align};direction:${dir};">
  <h1 style="margin:0 0 8px;font-size:20px;color:${params.primaryColor};${WRAP}">${escapeHtml(params.schoolName)}</h1>
  <p style="margin:0 0 16px;color:#374151;${WRAP}">${escapeHtml(params.greeting)}</p>
  <p style="margin:0 0 16px;font-size:16px;font-weight:bold;line-height:1.4;color:#111827;${WRAP}">${escapeHtml(params.headline)}</p>
  <h2 style="margin:24px 0 8px;font-size:14px;color:#374151;text-transform:uppercase;letter-spacing:0.05em;">${escapeHtml(params.detailsHeading)}</h2>
  ${renderDetailsTable(params.detailsRows)}
  ${params.videoBlock ?? ""}
  ${params.paymentHeading && params.paymentRows ? `<h2 style="margin:24px 0 8px;font-size:14px;color:#374151;text-transform:uppercase;letter-spacing:0.05em;">${escapeHtml(params.paymentHeading)}</h2>${renderDetailsTable(params.paymentRows)}` : ""}
  ${params.waiverBlock ?? ""}
  ${params.signInBlock ?? ""}
  ${params.footerNote ? `<p style="margin:24px 0 0;color:#6b7280;font-size:14px;">${escapeHtml(params.footerNote).split("\n").join("<br>")}</p>` : ""}
</div></body></html>`;
}

export function renderAppointmentClientConfirmationHtml(
  payload: AppointmentConfirmationPayload,
  primaryColor: string,
): string {
  const language = languageOf(payload.language);
  const strings = getEmailStrings(language, EMAIL_TEMPLATE_NAMES.APPOINTMENT_CONFIRMATION, payload.studioWords);

  const headline = payload.pendingWaiver
    ? interpolateTemplate(str(strings.headline_pending_waiver) ?? "", { serviceName: isolate(payload.serviceName) })
    : interpolateTemplate(str(strings.headline_confirmed) ?? "", { serviceName: isolate(payload.serviceName) });

  // Names and services are typed by people, in either script: each stays one block.
  const greeting = interpolateTemplate(str(strings.greeting) ?? "", { recipientName: isolate(payload.recipientName) });

  const detailsRows = [
    detailRow(str(strings.service_label) ?? "Service", payload.serviceName),
    detailRow(str(strings.when_label) ?? "When", payload.whenFormatted),
    detailRow(str(strings.location_label) ?? "Location", payload.location),
    answerRow(payload.answer),
  ].join("");

  const paymentRows = paymentPart(strings as Record<string, unknown>, payload.paymentSummary);

  // The waiver button: gradient with a solid bgcolor fallback; white text AA on both.
  const brand = deriveEmailBrand(primaryColor, primaryColor);
  let waiverBlock = "";
  if (payload.pendingWaiver) {
    const cta = str(strings.waiver_cta) ?? "Sign waiver";
    const deadlineLine = payload.deadlineDate
      ? interpolateTemplate(str(strings.no_show_policy) ?? "", { deadlineDate: payload.deadlineDate })
      : "";
    waiverBlock = `<div style="margin:24px 0;padding:16px;background:#fef3c7;border-radius:8px;">
      <p style="margin:0 0 8px;font-weight:bold;color:#92400e;">${escapeHtml(str(strings.waiver_warning_heading) ?? "")}</p>
      <p style="margin:0 0 12px;color:#78350f;">${escapeHtml(str(strings.waiver_warning_body) ?? "")}</p>
      ${deadlineLine ? `<p style="margin:0 0 12px;color:#78350f;">${escapeHtml(deadlineLine)}</p>` : ""}
      ${payload.signUrl ? `<p style="margin:0;"><table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;"><tr><td bgcolor="${brand.fill}" style="background-color:${brand.fill};background-image:linear-gradient(135deg, ${brand.fill}, ${brand.end});border-radius:6px;"><a href="${escapeHtml(payload.signUrl)}" style="display:inline-block;padding:10px 16px;color:#ffffff;text-decoration:none;border-radius:6px;">${escapeHtml(cta)}</a></td></tr></table></p>` : ""}
    </div>`;
  }

  // Sign-in button: every booked client has a login; this signs them straight in (3 days).
  const signInBody = str(strings.sign_in_body);
  const signInCta = str(strings.sign_in_cta);
  const signInBlock = isHttpLink(payload.signInUrl) && signInBody && signInCta
    ? signInBlockHtml({ body: signInBody, cta: signInCta, url: payload.signInUrl, color: brand.fill })
    : isHttpLink(payload.bookingUrl)
    // No login to sign in to (the email has one at another studio): the booking's own page.
    ? signInBlockHtml({
      body: copy(language, "appointment_reminder.sign_in_body"),
      cta: copy(language, "appointment_reminder.sign_in_cta"),
      url: payload.bookingUrl,
      color: brand.fill,
    })
    : "";
  const videoBlock = [
    isHttpLink(payload.videoLink)
      ? linkButtonHtml({ cta: str(strings.video_cta) ?? "Join the video call", url: payload.videoLink, color: brand.fill })
      : "",
    payload.prepare
      ? `<p style="margin:16px 0 0;color:#374151;${WRAP}"><b>${escapeHtml(str(strings.prepare_label) ?? "What to have ready")}</b><br>${escapeHtml(payload.prepare)}</p>`
      : "",
  ].join("");

  return renderShell({
    language,
    schoolName: payload.schoolName,
    videoBlock,
    greeting,
    headline,
    detailsHeading: str(strings.details_heading) ?? "Appointment details",
    detailsRows,
    paymentHeading: str(strings.payment_summary_heading) ?? "Payment summary",
    paymentRows,
    waiverBlock,
    signInBlock,
    footerNote: closingNote(str(strings.confirmation_note), payload.words),
    primaryColor,
  });
}

/** Our closing note, or the studio's message in its place, then its sign-off (owner, 23 Dec 2026). */
export function closingNote(
  ours: string | undefined,
  words: { message?: string | null; signoff?: string | null } | undefined,
): string | undefined {
  const message = words?.message?.trim() || ours;
  const signoff = words?.signoff?.trim();
  return [message, signoff].filter(Boolean).join("\n\n") || undefined;
}

export function buildAppointmentClientSubject(
  payload: AppointmentConfirmationPayload,
): string {
  const language = languageOf(payload.language);
  const strings = getEmailStrings(language, EMAIL_TEMPLATE_NAMES.APPOINTMENT_CONFIRMATION, payload.studioWords);
  return interpolateTemplate(str(strings.subject) ?? "Your appointment at {schoolName}", {
    schoolName: isolate(payload.schoolName),
  });
}

export function renderAppointmentTenantNotificationHtml(
  payload: AppointmentConfirmationPayload,
  primaryColor: string,
): string {
  const language = languageOf(payload.tenantLanguage);
  const strings = getEmailStrings(language, EMAIL_TEMPLATE_NAMES.APPOINTMENT_TENANT_NOTIFICATION, payload.studioWords);

  const detailsRows = [
    detailRow(str(strings.service_label) ?? "Service", payload.tenantServiceName),
    detailRow(str(strings.when_label) ?? "When", payload.tenantWhenFormatted),
    detailRow(str(strings.location_label) ?? "Location", payload.location),
    detailRow(str(strings.video_label) ?? "Video call", payload.videoLink),
    detailRow(str(strings.client_label) ?? "Client", payload.clientName),
    detailRow(str(strings.email_label) ?? "Email", payload.clientEmail),
    detailRow(str(strings.phone_label) ?? "Phone", payload.clientPhone),
    answerRow(payload.tenantAnswer),
  ].join("");

  const paymentRows = paymentPart(strings as Record<string, unknown>, payload.paymentSummary);

  return renderShell({
    language,
    schoolName: payload.schoolName,
    greeting: str(strings.greeting) ?? "Hello,",
    headline: str(strings.headline) ?? "A new appointment has been booked.",
    detailsHeading: str(strings.details_heading) ?? "Booking details",
    detailsRows,
    paymentHeading: str(strings.payment_summary_heading) ?? "Payment",
    paymentRows,
    primaryColor,
  });
}

export function buildAppointmentTenantSubject(
  payload: AppointmentConfirmationPayload,
): string {
  const language = languageOf(payload.tenantLanguage);
  const strings = getEmailStrings(language, EMAIL_TEMPLATE_NAMES.APPOINTMENT_TENANT_NOTIFICATION, payload.studioWords);
  return interpolateTemplate(str(strings.subject) ?? "New appointment — {serviceName}", {
    serviceName: payload.tenantServiceName,
  });
}
