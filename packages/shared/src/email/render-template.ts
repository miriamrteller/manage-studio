import React from 'react';
import { render } from '@react-email/render';
import type { EmailColorConfig, EmailFooterStrings } from '../email-templates/BaseEmailTemplate.js';
import ClassCancellationEmail from '../email-templates/ClassCancellationEmail.js';
import MagicLinkEmail from '../email-templates/MagicLinkEmail.js';
import StudioOwnerWelcomeEmail from '../email-templates/StudioOwnerWelcomeEmail.js';
import OtpEmail from '../email-templates/OtpEmail.js';
import PaymentReminderEmail from '../email-templates/PaymentReminderEmail.js';
import WaitingListOfferEmail from '../email-templates/WaitingListOfferEmail.js';
import WelcomeEmail from '../email-templates/WelcomeEmail.js';
import EnrolmentConfirmationEmail from '../email-templates/EnrolmentConfirmationEmail.js';
import EnrolmentAgeReviewRequestedEmail from '../email-templates/EnrolmentAgeReviewRequestedEmail.js';
import EnrolmentAgeReviewApprovedEmail from '../email-templates/EnrolmentAgeReviewApprovedEmail.js';
import EnrolmentAgeReviewDeclinedEmail from '../email-templates/EnrolmentAgeReviewDeclinedEmail.js';
import WaiverReminderEmail from '../email-templates/WaiverReminderEmail.js';
import WaiverCancelledEmail from '../email-templates/WaiverCancelledEmail.js';
import AdminAnnouncementEmail from '../email-templates/AdminAnnouncementEmail.js';
import QuoteSentEmail from '../email-templates/photographer/QuoteSentEmail.js';
import BookingConfirmedEmail from '../email-templates/photographer/BookingConfirmedEmail.js';
import ShootReminderEmail from '../email-templates/photographer/ShootReminderEmail.js';
import ShootThankYouEmail from '../email-templates/photographer/ShootThankYouEmail.js';
import GalleryReadyEmail from '../email-templates/photographer/GalleryReadyEmail.js';
import ReviewRequestEmail from '../email-templates/photographer/ReviewRequestEmail.js';
import ShootCancelledEmail from '../email-templates/photographer/ShootCancelledEmail.js';
import ContractSignedEmail from '../email-templates/photographer/ContractSignedEmail.js';
import ContractSignedStudioEmail from '../email-templates/photographer/ContractSignedStudioEmail.js';
import { getEmailColors } from '../config/email-colors.js';
import { EMAIL_TEMPLATE_NAMES, type EmailTemplateName, getEmailFooterStrings, getEmailStrings, getStudioEmailStrings, interpolateTemplate } from '../i18n/email.js';
import { deepMergeStrings } from './merge-strings.js';
import { normalizeEmailColors } from './normalize-colors.js';
import type { Language } from '../i18n/languages.js';
import type { StudioWords } from '../config/studio-words.js';

export type { EmailTemplateName, Language };
export { EMAIL_TEMPLATE_NAMES };

export function isSupportedEmailTemplate(
  name: string,
): name is EmailTemplateName {
  return Object.values(EMAIL_TEMPLATE_NAMES).includes(name as EmailTemplateName);
}

export interface RenderEmailTemplateInput {
  templateName: EmailTemplateName;
  language: Language;
  schoolName: string;
  schoolLogoUrl?: string;
  /** Tenant primary/accent from DB */
  tenantColors?: {
    primary_color?: string | null;
    accent_color?: string | null;
  };
  stringOverrides?: Record<string, unknown> | null;
  /** The © year in the footer. Shell builders pass EMAIL_YEAR_PLACEHOLDER (email/emailYear.ts). */
  year?: string;
  /**
   * The studio's vertical (tenants.skin). With healthDeclarations, names the document a client
   * signs (formDocumentForStudio): health declaration, contract or form.
   */
  vertical?: string | null;
  /** tenants.health_declaration: the studio's own Forms to sign setting (NULL: its skin's default). */
  healthDeclarations?: boolean | null;
  /**
   * What the studio calls its work (studioWordsOf); missing = its field's word. null leaves the
   * places open, for the shells built ahead of time.
   */
  studioWords?: StudioWords | null;
  /** Template-specific fields (snake_case from edge payloads) */
  variables?: Record<string, unknown>;
  subject?: string;
}

export interface RenderEmailTemplateResult {
  html: string;
  subject: string;
}

function str(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function num(value: unknown, fallback: number): number {
  return typeof value === 'number' && !Number.isNaN(value) ? value : fallback;
}

function getFooterStrings(language: Language): EmailFooterStrings {
  const base = getEmailFooterStrings(language) as {
    footer?: EmailFooterStrings;
  };
  return base.footer ?? {};
}

function buildSubject(
  templateStrings: Record<string, unknown>,
  schoolName: string,
  fallback: string,
): string {
  const subjectTemplate = str(templateStrings.subject) || str(templateStrings.preview) || fallback;
  return interpolateTemplate(subjectTemplate, { schoolName, studioName: schoolName });
}

function mergeTemplateStrings(
  language: Language,
  templateName: EmailTemplateName,
  overrides: Record<string, unknown> | null | undefined,
  vertical?: string | null,
  healthDeclarations?: boolean | null,
  studioWords?: StudioWords | null,
): Record<string, unknown> {
  const base = getStudioEmailStrings(language, templateName, vertical, healthDeclarations, studioWords);
  return deepMergeStrings(base, overrides ?? undefined);
}

function buildComponent(
  input: RenderEmailTemplateInput,
  strings: Record<string, unknown>,
  colors: EmailColorConfig,
  footerStrings: EmailFooterStrings,
): React.ReactElement {
  const { templateName, language, schoolName, schoolLogoUrl, variables = {} } = input;
  const v = variables;

  const common = {
    schoolName,
    schoolLogoUrl,
    language,
    colors,
    footerStrings,
    strings,
  };

  switch (templateName) {
    case EMAIL_TEMPLATE_NAMES.OTP:
      return React.createElement(OtpEmail, {
        ...common,
        otpCode: str(v.otpCode) || str(v.code),
        expiresInMinutes: num(v.expiresInMinutes, num(v.expiryMinutes, 10)),
        recipientName: str(v.recipientName) || undefined,
        usageContext:
          (v.usageContext as 'whatsapp_verification' | 'email_verification' | 'security_reset') ||
          'email_verification',
      });

    case EMAIL_TEMPLATE_NAMES.MAGIC_LINK:
      return React.createElement(MagicLinkEmail, {
        ...common,
        magicLinkUrl: str(v.magicLinkUrl) || str(v.confirmationUrl),
        otpCode: str(v.otpCode) || str(v.token) || undefined,
        recipientName: str(v.recipientName) || undefined,
      });

    case EMAIL_TEMPLATE_NAMES.STUDIO_OWNER_WELCOME:
      return React.createElement(StudioOwnerWelcomeEmail, {
        studioName: schoolName,
        studioUrl: str(v.studioUrl),
        inviteUrl: str(v.inviteUrl) || str(v.confirmationUrl),
        logoUrl: schoolLogoUrl,
        language,
        colors,
        footerStrings,
        strings,
      });

    case EMAIL_TEMPLATE_NAMES.WELCOME:
      return React.createElement(WelcomeEmail, {
        ...common,
        recipientName: str(v.recipientName, 'there'),
        enrolledClassName: str(v.enrolledClassName) || str(v.className),
        enrolledTermName: str(v.enrolledTermName) || str(v.termName),
        dashboardUrl: str(v.dashboardUrl) || str(v.portalUrl, 'https://manage-studio.app/dashboard'),
      });

    case EMAIL_TEMPLATE_NAMES.PAYMENT_REMINDER:
      return React.createElement(PaymentReminderEmail, {
        ...common,
        recipientName: str(v.recipientName, 'there'),
        amountOutstandingFormatted:
          str(v.amountOutstandingFormatted) || str(v.amount) || str(v.amountFormatted),
        enrolledClassName: str(v.enrolledClassName) || str(v.className) || str(v.description),
        dueDate: str(v.dueDate, '—'),
        paymentUrl: str(v.paymentUrl, '#'),
        invoiceId: str(v.invoiceId) || undefined,
        daysSinceOverdue: num(v.daysSinceOverdue, 0) || undefined,
      });

    case EMAIL_TEMPLATE_NAMES.CLASS_CANCELLATION:
      return React.createElement(ClassCancellationEmail, {
        ...common,
        recipientName: str(v.recipientName, 'there'),
        cancelledClassName: str(v.cancelledClassName) || str(v.className),
        cancellationReason: str(v.cancellationReason) || undefined,
      });

    case EMAIL_TEMPLATE_NAMES.WAITING_LIST_OFFER:
      return React.createElement(WaitingListOfferEmail, {
        ...common,
        recipientName: str(v.recipientName, 'there'),
        className: str(v.className) || str(v.enrolledClassName),
        availableSlots: num(v.availableSlots, 1),
        offerExpiryDate:
          str(v.offerExpiryDate) || str(v.expirationTime) || str(v.expiryTime),
        enrollNowUrl: str(v.enrollNowUrl) || str(v.enrollUrl) || str(v.enrollmentUrl, '#'),
        termName: str(v.termName) || str(v.enrolledTermName) || undefined,
        classDetails: v.classDetails as
          | {
              startDate?: string;
              endDate?: string;
              day?: string;
              time?: string;
              teacher?: string;
            }
          | undefined,
      });

    case EMAIL_TEMPLATE_NAMES.ENROLMENT_CONFIRMATION: {
      const studentName = str(v.studentName) || str(v.recipientName, 'there');
      const recipientName = str(v.recipientName) || studentName;
      const showStudentRow =
        typeof v.showStudentRow === 'boolean'
          ? v.showStudentRow
          : studentName !== recipientName;
      const paymentRaw = v.paymentSummary;
      const paymentSummary =
        paymentRaw && typeof paymentRaw === 'object' && !Array.isArray(paymentRaw)
          ? (paymentRaw as Record<string, unknown>)
          : {};

      return React.createElement(EnrolmentConfirmationEmail, {
        ...common,
        recipientName,
        studentName,
        showStudentRow,
        headline: str(v.headline) || undefined,
        detailsHeading: str(v.detailsHeading) || undefined,
        itemLabel: str(v.itemLabel) || undefined,
        previewText: str(v.previewText) || undefined,
        className: str(v.className) || str(v.enrolledClassName),
        classDetails: v.classDetails as
          | { day?: string; time?: string; startDate?: string; teacher?: string }
          | undefined,
        location: str(v.location) || undefined,
        paymentSummary: {
          amountFormatted: str(paymentSummary.amountFormatted, '—'),
          paidOnFormatted: str(paymentSummary.paidOnFormatted, '—'),
          paymentMethodLabel: str(paymentSummary.paymentMethodLabel, '—'),
        },
        pendingWaiver: Boolean(v.pendingWaiver),
        signUrl: str(v.signUrl) || undefined,
        deadlineDate: str(v.deadlineDate) || undefined,
      });
    }

    case EMAIL_TEMPLATE_NAMES.WAIVER_REMINDER:
      return React.createElement(WaiverReminderEmail, {
        ...common,
        recipientName: str(v.recipientName) || str(v.studentName, 'there'),
        className: str(v.className) || str(v.enrolledClassName),
        signUrl: str(v.signUrl, '#'),
        deadlineDate: str(v.deadlineDate, new Date().toISOString()),
        isUrgent: Boolean(v.isUrgent),
      });

    case EMAIL_TEMPLATE_NAMES.WAIVER_CANCELLED:
      return React.createElement(WaiverCancelledEmail, {
        ...common,
        recipientName: str(v.recipientName) || str(v.studentName, 'there'),
        className: str(v.className) || str(v.enrolledClassName),
        refundNote: str(v.refundNote, 'A full refund has been issued to your original payment method.'),
      });

    case EMAIL_TEMPLATE_NAMES.ENROLMENT_AGE_REVIEW_REQUESTED:
      return React.createElement(EnrolmentAgeReviewRequestedEmail, {
        ...common,
        studentName: str(v.studentName),
        className: str(v.className),
        studentAge:
          typeof v.studentAge === 'number' ? v.studentAge : str(v.studentAge) || undefined,
        classAgeRange: str(v.classAgeRange) || undefined,
        parentNote: str(v.parentNote),
        reviewUrl: str(v.reviewUrl, '#'),
      });

    case EMAIL_TEMPLATE_NAMES.ENROLMENT_AGE_REVIEW_APPROVED:
      return React.createElement(EnrolmentAgeReviewApprovedEmail, {
        ...common,
        recipientName: str(v.recipientName, 'there'),
        studentName: str(v.studentName),
        className: str(v.className),
        payUrl: str(v.payUrl, '#'),
      });

    case EMAIL_TEMPLATE_NAMES.ENROLMENT_AGE_REVIEW_DECLINED:
      return React.createElement(EnrolmentAgeReviewDeclinedEmail, {
        ...common,
        recipientName: str(v.recipientName, 'there'),
        studentName: str(v.studentName),
        className: str(v.className),
        declineReason: str(v.declineReason) || undefined,
      });

    case EMAIL_TEMPLATE_NAMES.ADMIN_ANNOUNCEMENT:
      return React.createElement(AdminAnnouncementEmail, {
        ...common,
        subject: str(v.subject),
        body: str(v.body),
      });

    case EMAIL_TEMPLATE_NAMES.QUOTE_SENT:
      return React.createElement(QuoteSentEmail, {
        ...common,
        recipientName: str(v.recipientName, 'there'),
        quoteUrl: str(v.quoteUrl, '#'),
        totalFormatted: str(v.totalFormatted, '—'),
        validUntil: str(v.validUntil, '—'),
        shootDate: str(v.shootDate, '—'),
      });

    case EMAIL_TEMPLATE_NAMES.BOOKING_CONFIRMED:
      return React.createElement(BookingConfirmedEmail, {
        ...common,
        recipientName: str(v.recipientName, 'there'),
        shootDate: str(v.shootDate, '—'),
        totalFormatted: str(v.totalFormatted, '—'),
        depositFormatted: str(v.depositFormatted, '—'),
        balanceFormatted: str(v.balanceFormatted, '—'),
        balanceDueDate: str(v.balanceDueDate, '—'),
        quoteUrl: str(v.quoteUrl, '#'),
        // Optional next steps: absent → today's email without the steps.
        signUrl: typeof v.signUrl === 'string' && v.signUrl ? v.signUrl : undefined,
        payUrl: typeof v.payUrl === 'string' && v.payUrl ? v.payUrl : undefined,
      });

    case EMAIL_TEMPLATE_NAMES.SHOOT_REMINDER:
      return React.createElement(ShootReminderEmail, {
        ...common,
        recipientName: str(v.recipientName, 'there'),
        shootDate: str(v.shootDate, '—'),
        shootTime: str(v.shootTime, '—'),
        location: str(v.location, '—'),
      });

    case EMAIL_TEMPLATE_NAMES.SHOOT_THANK_YOU:
      return React.createElement(ShootThankYouEmail, {
        ...common,
        recipientName: str(v.recipientName, 'there'),
      });

    case EMAIL_TEMPLATE_NAMES.GALLERY_READY:
      return React.createElement(GalleryReadyEmail, {
        ...common,
        recipientName: str(v.recipientName, 'there'),
        galleryUrl: str(v.galleryUrl, '#'),
      });

    case EMAIL_TEMPLATE_NAMES.SHOOT_CANCELLED:
      return React.createElement(ShootCancelledEmail, {
        ...common,
        recipientName: str(v.recipientName, 'there'),
        shootDate: str(v.shootDate, '—'),
        shootTime: str(v.shootTime, '—'),
      });

    case EMAIL_TEMPLATE_NAMES.REVIEW_REQUEST:
      return React.createElement(ReviewRequestEmail, {
        ...common,
        recipientName: str(v.recipientName, 'there'),
        reviewUrl: str(v.reviewUrl, '#'),
      });

    case EMAIL_TEMPLATE_NAMES.CONTRACT_SIGNED_CLIENT:
      return React.createElement(ContractSignedEmail, {
        ...common,
        recipientName: str(v.recipientName, 'there'),
        shootDate: str(v.shootDate, '—'),
        packageName: str(v.packageName, '—'),
        signedAt: str(v.signedAt, '—'),
        downloadUrl: str(v.downloadUrl, '#'),
      });

    case EMAIL_TEMPLATE_NAMES.CONTRACT_SIGNED_STUDIO:
      return React.createElement(ContractSignedStudioEmail, {
        ...common,
        clientName: str(v.clientName, '—'),
        shootDate: str(v.shootDate, '—'),
        packageName: str(v.packageName, '—'),
        signedAt: str(v.signedAt, '—'),
        downloadUrl: str(v.downloadUrl, '#'),
      });

    default:
      throw new Error(`Unsupported email template: ${templateName}`);
  }
}

/**
 * Render a React Email template to HTML + subject line.
 */
export async function renderEmailTemplate(
  input: RenderEmailTemplateInput,
): Promise<RenderEmailTemplateResult> {
  const strings = mergeTemplateStrings(
    input.language,
    input.templateName,
    input.stringOverrides,
    input.vertical,
    input.healthDeclarations,
    input.studioWords,
  );

  const rawColors = input.tenantColors
    ? getEmailColors(input.tenantColors)
    : getEmailColors();
  const colors = normalizeEmailColors(rawColors);
  const footerStrings = { ...getFooterStrings(input.language), ...(input.year ? { year: input.year } : {}) };

  const element = buildComponent(input, strings, colors, footerStrings);
  const html = await render(element);

  const subject =
    input.subject ??
    buildSubject(strings, input.schoolName, input.templateName.replace(/_/g, ' '));

  return { html, subject };
}
