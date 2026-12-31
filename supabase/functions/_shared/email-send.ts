import { EMAIL_TEMPLATE_NAMES, isSupportedEmailTemplate, renderEmailTemplate, type EmailTemplateName, type RenderEmailTemplateInput } from "./email-dist/email/render-template.js";
import { renderPaymentReminderHtml } from "./render-payment-email.ts";
import { isPayDirectMethod } from "./email-dist/paymentMethods.js";
import type { PayWayLine } from "./email-dist/payText.js";
import { renderAdminAnnouncementHtml } from "./render-admin-announcement-email.ts";
import { renderWaiverReminderHtml } from "./render-waiver-reminder-email.ts";
import {
  renderAgeReviewRequestedNotice,
  renderClassCancellationNotice,
  renderOtpNotice,
  renderWaiverCancelledNotice,
  type OtpUsageContext,
} from "./render-notice-emails.ts";
import { applyOwnWordsAfterGreeting, applyOwnWordsToShell } from "./own-email-words.ts";
import {
  isPhotographerEmailKey,
  renderPhotographerEmail,
} from "./photographer-emails/render.ts";
import {
  buildEnrolmentConfirmationSubject,
  renderEnrolmentConfirmationHtml,
} from "./render-enrolment-confirmation-email.ts";

export {
  EMAIL_TEMPLATE_NAMES,
  isSupportedEmailTemplate,
  renderEmailTemplate,
};
export type { Language, EmailTemplateName, RenderEmailTemplateInput };

export interface SendRenderedEmailOptions {
  to: string;
  from: string;
  subject?: string;
  /** Studio's real inbox — see resolveTenantSender(). */
  replyTo?: string;
  renderInput: RenderEmailTemplateInput;
  /** Its row in Notifications › History; loggedAs defaults to the template's. */
  history?: Omit<EmailHistory, "loggedAs"> & { loggedAs?: string };
}

import { type EmailHistory, sendHtmlEmail, type SendEmailResult } from "./email-client.ts";
import { languageOf, type Language } from "./email-dist/i18n/languages.js";

export { sendHtmlEmail };

function str(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

/** Studio colours for a pre-rendered shell, with the same defaults as the other shells. */
function shellColours(renderInput: RenderEmailTemplateInput): { primaryColor: string; accentColor: string } {
  return {
    primaryColor: renderInput.tenantColors?.primary_color ?? "#2563eb",
    accentColor: renderInput.tenantColors?.accent_color ?? "#dc2626",
  };
}

export async function sendRenderedEmail(
  options: SendRenderedEmailOptions,
): Promise<SendEmailResult> {
  const { renderInput, subject: subjectOverride } = options;
  const variables = renderInput.variables ?? {};

  let html: string;
  let subject: string;

  if (renderInput.templateName === EMAIL_TEMPLATE_NAMES.PAYMENT_REMINDER) {
    html = renderPaymentReminderHtml({
      language: languageOf(renderInput.language),
      schoolName: renderInput.schoolName,
      recipientName: str(variables.recipientName, "there"),
      amountFormatted:
        str(variables.amountOutstandingFormatted) ||
        str(variables.amount) ||
        str(variables.amountFormatted),
      className:
        str(variables.enrolledClassName) ||
        str(variables.className) ||
        str(variables.description),
      dueDate: str(variables.dueDate, "—"),
      paymentUrl: str(variables.paymentUrl, "#"),
      description: str(variables.description),
      primaryColor: renderInput.tenantColors?.primary_color ?? "#2563eb",
      accentColor: renderInput.tenantColors?.accent_color ?? "#dc2626",
      intro: str(variables.intro) || undefined,
      ctaButton: str(variables.ctaButton) || undefined,
      offline: variables.offlinePayment === true
        ? { instructions: str(variables.offlineInstructions) || null, ways: payWaysFrom(variables.offlineWays) }
        : undefined,
      afterText: str(variables.afterText) || undefined,
    });
    // The studio's own words (owner, 17 Dec 2026); the card link keeps its intro under them.
    html = applyOwnWordsToShell(
      html,
      { message: str(variables.ownMessage), signoff: str(variables.ownSignoff), locked: str(variables.description) },
      variables.ownMessageBeforeIntro === true ? "before" : "replace",
    );
    subject =
      subjectOverride ??
      renderInput.subject ??
      `Payment required — ${str(variables.enrolledClassName) || str(variables.className) || "class"}`;
  } else if (renderInput.templateName === EMAIL_TEMPLATE_NAMES.ENROLMENT_CONFIRMATION) {
    const language = languageOf(renderInput.language);
    const classDetailsRaw = variables.classDetails;
    const classDetails =
      classDetailsRaw && typeof classDetailsRaw === "object" && !Array.isArray(classDetailsRaw)
        ? (classDetailsRaw as Record<string, unknown>)
        : undefined;
    const paymentRaw = variables.paymentSummary;
    const paymentSummary =
      paymentRaw && typeof paymentRaw === "object" && !Array.isArray(paymentRaw)
        ? (paymentRaw as Record<string, unknown>)
        : {};
    const studentName = str(variables.studentName) || str(variables.recipientName, "there");
    const recipientName = str(variables.recipientName) || studentName;

    html = renderEnrolmentConfirmationHtml({
      language,
      schoolName: renderInput.schoolName,
      recipientName,
      studentName,
      showStudentRow: typeof variables.showStudentRow === "boolean"
        ? variables.showStudentRow
        : studentName !== recipientName,
      className: str(variables.className) || str(variables.enrolledClassName, "class"),
      isBooking: variables.isBooking === true,
      classDetails: classDetails
        ? {
          day: str(classDetails.day),
          time: str(classDetails.time),
          startDate: str(classDetails.startDate),
          teacher: str(classDetails.teacher),
        }
        : undefined,
      location: str(variables.location) || undefined,
      paymentSummary: {
        amountFormatted: str(paymentSummary.amountFormatted, "—"),
        paidOnFormatted: str(paymentSummary.paidOnFormatted, "—"),
        paymentMethodLabel: str(paymentSummary.paymentMethodLabel, "—"),
      },
      pendingWaiver: Boolean(variables.pendingWaiver),
      vertical: renderInput.vertical ?? null,
      healthDeclarations: renderInput.healthDeclarations ?? null,
      signUrl: str(variables.signUrl) || undefined,
      signInUrl: str(variables.signInUrl) || undefined,
      words: { message: str(variables.ownMessage), signoff: str(variables.ownSignoff) },
      deadlineDate: str(variables.deadlineDate) || undefined,
      primaryColor: renderInput.tenantColors?.primary_color ?? "#2563eb",
      accentColor: renderInput.tenantColors?.accent_color ?? "#dc2626",
    });
    subject =
      subjectOverride ??
      renderInput.subject ??
      buildEnrolmentConfirmationSubject(language, renderInput.schoolName, variables.isBooking === true);
  } else if (isPhotographerEmailKey(renderInput.templateName)) {
    const rendered = renderPhotographerEmail({
      key: renderInput.templateName,
      language: languageOf(renderInput.language),
      schoolName: renderInput.schoolName,
      primaryColor: renderInput.tenantColors?.primary_color ?? "#2563eb",
      accentColor: renderInput.tenantColors?.accent_color ?? "#dc2626",
      variables: Object.fromEntries(
        Object.entries(variables).filter((entry): entry is [string, string] => typeof entry[1] === "string"),
      ),
      vertical: renderInput.vertical ?? null,
      studioWords: renderInput.studioWords ?? undefined,
    });
    // The studio's own words (owner, 17 Dec 2026).
    html = applyOwnWordsAfterGreeting(rendered.html, { message: str(variables.ownMessage), signoff: str(variables.ownSignoff) });
    subject = subjectOverride ?? renderInput.subject ?? rendered.subject;
  } else if (renderInput.templateName === EMAIL_TEMPLATE_NAMES.ADMIN_ANNOUNCEMENT) {
    html = renderAdminAnnouncementHtml({
      language: languageOf(renderInput.language),
      schoolName: renderInput.schoolName,
      subject: str(variables.subject),
      body: str(variables.body),
      primaryColor: renderInput.tenantColors?.primary_color ?? "#2563eb",
      accentColor: renderInput.tenantColors?.accent_color ?? "#dc2626",
    });
    subject = subjectOverride ?? str(variables.subject) ?? renderInput.subject ?? "Announcement";
  } else if (renderInput.templateName === EMAIL_TEMPLATE_NAMES.WAIVER_REMINDER) {
    const rendered = renderWaiverReminderHtml({
      language: languageOf(renderInput.language),
      schoolName: renderInput.schoolName,
      vertical: renderInput.vertical ?? null,
      healthDeclarations: renderInput.healthDeclarations ?? null,
      recipientName: str(variables.recipientName) || str(variables.studentName, "there"),
      className: str(variables.className) || str(variables.enrolledClassName),
      signUrl: str(variables.signUrl, "#"),
      deadlineDate: str(variables.deadlineDate) || undefined,
      isUrgent: Boolean(variables.isUrgent),
      primaryColor: renderInput.tenantColors?.primary_color ?? "#2563eb",
      accentColor: renderInput.tenantColors?.accent_color ?? "#dc2626",
    });
    // The studio's own words (owner, 17 Dec 2026).
    html = applyOwnWordsToShell(rendered.html, {
      message: str(variables.ownMessage),
      signoff: str(variables.ownSignoff),
      locked: str(variables.className) || str(variables.enrolledClassName),
    });
    subject = subjectOverride ?? renderInput.subject ?? rendered.subject;
  } else if (renderInput.templateName === EMAIL_TEMPLATE_NAMES.OTP) {
    const expiry = typeof variables.expiresInMinutes === "number"
      ? variables.expiresInMinutes
      : typeof variables.expiryMinutes === "number"
      ? variables.expiryMinutes
      : 10;
    const rendered = renderOtpNotice({
      language: languageOf(renderInput.language),
      schoolName: renderInput.schoolName,
      code: str(variables.otpCode) || str(variables.code),
      expiresInMinutes: expiry,
      recipientName: str(variables.recipientName) || undefined,
      usageContext: (str(variables.usageContext) || undefined) as OtpUsageContext | undefined,
      ...shellColours(renderInput),
    });
    html = rendered.html;
    subject = subjectOverride ?? renderInput.subject ?? rendered.subject;
  } else if (renderInput.templateName === EMAIL_TEMPLATE_NAMES.CLASS_CANCELLATION) {
    const rendered = renderClassCancellationNotice({
      language: languageOf(renderInput.language),
      schoolName: renderInput.schoolName,
      recipientName: str(variables.recipientName, "there"),
      className: str(variables.cancelledClassName) || str(variables.className),
      cancellationReason: str(variables.cancellationReason) || undefined,
      ...shellColours(renderInput),
    });
    html = rendered.html;
    subject = subjectOverride ?? renderInput.subject ?? rendered.subject;
  } else if (renderInput.templateName === EMAIL_TEMPLATE_NAMES.WAIVER_CANCELLED) {
    const rendered = renderWaiverCancelledNotice({
      language: languageOf(renderInput.language),
      schoolName: renderInput.schoolName,
      vertical: renderInput.vertical ?? null,
      healthDeclarations: renderInput.healthDeclarations ?? null,
      recipientName: str(variables.recipientName) || str(variables.studentName, "there"),
      className: str(variables.className) || str(variables.enrolledClassName),
      refundNote: str(variables.refundNote, "A full refund has been issued to your original payment method."),
      ...shellColours(renderInput),
    });
    html = rendered.html;
    subject = subjectOverride ?? renderInput.subject ?? rendered.subject;
  } else if (renderInput.templateName === EMAIL_TEMPLATE_NAMES.ENROLMENT_AGE_REVIEW_REQUESTED) {
    const rendered = renderAgeReviewRequestedNotice({
      language: languageOf(renderInput.language),
      schoolName: renderInput.schoolName,
      studentName: str(variables.studentName),
      className: str(variables.className),
      studentAge: typeof variables.studentAge === "number" ? variables.studentAge : str(variables.studentAge) || undefined,
      classAgeRange: str(variables.classAgeRange) || undefined,
      parentNote: str(variables.parentNote),
      reviewUrl: str(variables.reviewUrl, "#"),
      ...shellColours(renderInput),
    });
    html = rendered.html;
    subject = subjectOverride ?? renderInput.subject ?? rendered.subject;
  } else {
    const rendered = await renderEmailTemplate({
      ...renderInput,
      subject: subjectOverride ?? renderInput.subject,
    });
    html = rendered.html;
    subject = rendered.subject;
  }

  return sendHtmlEmail({
    to: options.to,
    from: options.from,
    subject,
    html,
    replyTo: options.replyTo,
    history: options.history
      ? { ...options.history, loggedAs: options.history.loggedAs ?? renderInput.templateName }
      : undefined,
  });
}

/** The ways to pay a reminder lists (built by studioPayText); anything malformed is left out. */
function payWaysFrom(value: unknown): PayWayLine[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((w) =>
    w && typeof w === "object" && isPayDirectMethod((w as PayWayLine).method)
      ? [{
        method: (w as PayWayLine).method,
        text: typeof (w as PayWayLine).text === "string" ? (w as PayWayLine).text : null,
        ...(typeof (w as PayWayLine).name === "string" ? { name: (w as PayWayLine).name } : {}),
      }]
      : []
  );
}
