/**
 * Email wording in each language, without zod, so Edge code can read a template's
 * strings without pulling zod in (email.ts re-exports all of this).
 */

import enTemplates from './email-templates-en.json' with { type: 'json' };
import heTemplates from './email-templates-he.json' with { type: 'json' };
import enFormDocuments from './email-form-documents-en.json' with { type: 'json' };
import heFormDocuments from './email-form-documents-he.json' with { type: 'json' };
import enPhotographer from './email-templates-photographer-en.json' with { type: 'json' };
import hePhotographer from './email-templates-photographer-he.json' with { type: 'json' };
import { fallbackChain, type Language } from './languages.js';

type Wording = Record<string, Record<string, unknown>>;

/**
 * Each language's email wording. A new language adds its three files here (the type makes
 * every language in the language list have them). A key it lacks shows in its fallback language.
 */
export const EMAIL_WORDING: Record<Language, { templates: Wording; formDocuments: Record<string, Wording>; photographer: Wording }> = {
  en: { templates: enTemplates, formDocuments: enFormDocuments, photographer: enPhotographer },
  he: { templates: heTemplates, formDocuments: heFormDocuments, photographer: hePhotographer },
};

/** One email's strings in a language: its fallback languages' strings first, then its own on top. */
export function wordingFor(language: Language, pick: (wording: (typeof EMAIL_WORDING)[Language]) => Record<string, unknown> | undefined) {
  const layers = fallbackChain(language)
    .reverse()
    .map((code) => pick(EMAIL_WORDING[code]))
    .filter((layer): layer is Record<string, unknown> => Boolean(layer));
  return layers.length === 0 ? undefined : Object.assign({}, ...layers) as Record<string, unknown>;
}

/**
 * Supported template names
 * Aligns with actual email template files in packages/shared/src/email-templates/
 */
export const EMAIL_TEMPLATE_NAMES = {
  OTP: 'otp',
  MAGIC_LINK: 'magic_link',
  /** New studio owner's invite (send-auth-email, action "invite"). */
  STUDIO_OWNER_WELCOME: 'studio_owner_welcome',
  WELCOME: 'welcome',
  PAYMENT_REMINDER: 'payment_reminder',
  CLASS_CANCELLATION: 'class_cancellation',
  WAITING_LIST_OFFER: 'waiting_list_offer',
  ENROLMENT_CONFIRMATION: 'enrolment_confirmation',
  WAIVER_REMINDER: 'waiver_reminder',
  WAIVER_CANCELLED: 'waiver_cancelled',
  ENROLMENT_AGE_REVIEW_REQUESTED: 'enrolment_age_review_requested',
  ENROLMENT_AGE_REVIEW_APPROVED: 'enrolment_age_review_approved',
  ENROLMENT_AGE_REVIEW_DECLINED: 'enrolment_age_review_declined',
  ADMIN_ANNOUNCEMENT: 'admin_announcement',
  APPOINTMENT_CONFIRMATION: 'appointment_confirmation',
  APPOINTMENT_TENANT_NOTIFICATION: 'appointment_tenant_notification',
  // Photographer automatic emails (tenant_automatic_emails.email_key)
  QUOTE_SENT: 'quote_sent',
  BOOKING_CONFIRMED: 'booking_confirmed',
  SHOOT_REMINDER: 'shoot_reminder',
  SHOOT_THANK_YOU: 'shoot_thank_you',
  GALLERY_READY: 'gallery_ready',
  REVIEW_REQUEST: 'review_request',
  SHOOT_CANCELLED: 'shoot_cancelled',
  CONTRACT_SIGNED_CLIENT: 'contract_signed_client',
  CONTRACT_SIGNED_STUDIO: 'contract_signed_studio',
} as const;

export type EmailTemplateName = typeof EMAIL_TEMPLATE_NAMES[keyof typeof EMAIL_TEMPLATE_NAMES];

/**
 * Get email template strings for a specific template and language
 * @param language - a language from the language list (languages.ts)
 * @param templateName - Name of the template (see EMAIL_TEMPLATE_NAMES)
 * @returns Object containing all strings for that template
 * @throws Error if template or language not found
 *
 * Example:
 * const otpStrings = getEmailStrings('he', 'otp');
 * const greeting = otpStrings.greeting_hello; // "שלום,"
 */
export function getEmailStrings(
  language: Language,
  templateName: EmailTemplateName,
): Record<string, unknown> {
  const template = wordingFor(language, (wording) => wording.templates[templateName]);

  if (!template) {
    throw new Error(
      `Email template not found: ${templateName} in language ${language}`,
    );
  }

  return template as Record<string, unknown>;
}

