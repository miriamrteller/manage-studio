/**
 * Email i18n Loader
 * Loads email template strings from i18n JSON files
 * Non-async (synchronous) for use in Supabase Edge Functions
 * Adheres to SPEC.md 1.9.1: No hard-coded UI strings
 */

import enTemplates from './email-templates-en.json' with { type: 'json' };
import heTemplates from './email-templates-he.json' with { type: 'json' };
import enFormDocuments from './email-form-documents-en.json' with { type: 'json' };
import heFormDocuments from './email-form-documents-he.json' with { type: 'json' };
import enPhotographer from './email-templates-photographer-en.json' with { type: 'json' };
import hePhotographer from './email-templates-photographer-he.json' with { type: 'json' };
import { z } from 'zod';
import { SUPPORTED_LANGUAGES, fallbackChain, type Language } from './languages.js';
import { formDocumentForStudio } from '../legal/signed-template.js';

type Wording = Record<string, Record<string, unknown>>;

/**
 * Each language's email wording. A new language adds its three files here (the type makes
 * every language in the language list have them). A key it lacks shows in its fallback language.
 */
const EMAIL_WORDING: Record<Language, { templates: Wording; formDocuments: Record<string, Wording>; photographer: Wording }> = {
  en: { templates: enTemplates, formDocuments: enFormDocuments, photographer: enPhotographer },
  he: { templates: heTemplates, formDocuments: heFormDocuments, photographer: hePhotographer },
};

/** One email's strings in a language: its fallback languages' strings first, then its own on top. */
function wordingFor(language: Language, pick: (wording: (typeof EMAIL_WORDING)[Language]) => Record<string, unknown> | undefined) {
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

/**
 * Get base footer strings (shared across all templates)
 * @param language - a language from the language list (languages.ts)
 * @returns Footer string object
 */
export function getEmailFooterStrings(language: Language): Record<string, unknown> {
  const footer = wordingFor(language, (wording) => wording.templates.base);

  if (!footer) {
    throw new Error(`Email base strings not found for language ${language}`);
  }

  return footer as Record<string, unknown>;
}

/**
 * Validate that a template name is supported
 * @param templateName - Template name to validate
 * @returns true if template is supported
 */
export function isValidTemplateName(templateName: unknown): templateName is EmailTemplateName {
  return (
    typeof templateName === 'string' &&
    Object.values(EMAIL_TEMPLATE_NAMES).includes(templateName as EmailTemplateName)
  );
}

/**
 * Get all available template names
 * @returns Array of valid template names
 */
export function getAvailableTemplates(): EmailTemplateName[] {
  return Object.values(EMAIL_TEMPLATE_NAMES);
}

/**
 * Interpolate variables in template strings
 * Replaces {variableName} with corresponding values
 * Example: interpolate("Hello {name}", { name: "Alice" }) → "Hello Alice"
 * @param template - Template string with {variableName} placeholders
 * @param variables - Object with variable values
 * @returns Interpolated string
 */
export function interpolateTemplate(
  template: string,
  variables: Record<string, string | number>,
): string {
  return template.replace(/{(\w+)}/g, (match, key) => {
    const value = variables[key];
    if (value === undefined) {
      console.warn(`Missing variable in template interpolation: ${key}`);
      return match; // Return original {key} if variable not found
    }
    return String(value);
  });
}

/**
 * Type schema for validating email template names
 */
const TemplateNameSchema = z.enum([
  EMAIL_TEMPLATE_NAMES.OTP,
  EMAIL_TEMPLATE_NAMES.MAGIC_LINK,
  EMAIL_TEMPLATE_NAMES.STUDIO_OWNER_WELCOME,
  EMAIL_TEMPLATE_NAMES.WELCOME,
  EMAIL_TEMPLATE_NAMES.PAYMENT_REMINDER,
  EMAIL_TEMPLATE_NAMES.CLASS_CANCELLATION,
  EMAIL_TEMPLATE_NAMES.WAITING_LIST_OFFER,
  EMAIL_TEMPLATE_NAMES.ENROLMENT_CONFIRMATION,
  EMAIL_TEMPLATE_NAMES.WAIVER_REMINDER,
  EMAIL_TEMPLATE_NAMES.WAIVER_CANCELLED,
  EMAIL_TEMPLATE_NAMES.ENROLMENT_AGE_REVIEW_REQUESTED,
  EMAIL_TEMPLATE_NAMES.ENROLMENT_AGE_REVIEW_APPROVED,
  EMAIL_TEMPLATE_NAMES.ENROLMENT_AGE_REVIEW_DECLINED,
  EMAIL_TEMPLATE_NAMES.ADMIN_ANNOUNCEMENT,
  EMAIL_TEMPLATE_NAMES.APPOINTMENT_CONFIRMATION,
  EMAIL_TEMPLATE_NAMES.APPOINTMENT_TENANT_NOTIFICATION,
  EMAIL_TEMPLATE_NAMES.QUOTE_SENT,
  EMAIL_TEMPLATE_NAMES.BOOKING_CONFIRMED,
  EMAIL_TEMPLATE_NAMES.SHOOT_REMINDER,
  EMAIL_TEMPLATE_NAMES.SHOOT_THANK_YOU,
  EMAIL_TEMPLATE_NAMES.GALLERY_READY,
  EMAIL_TEMPLATE_NAMES.CONTRACT_SIGNED_CLIENT,
  EMAIL_TEMPLATE_NAMES.CONTRACT_SIGNED_STUDIO,
]);

const LanguageSchema = z.enum(SUPPORTED_LANGUAGES as [Language, ...Language[]]);

/**
 * Validate and get email strings with type safety
 * Throws if input is invalid
 */
export function getEmailStringsValidated(
  language: unknown,
  templateName: unknown,
): Record<string, unknown> {
  const validatedLanguage = LanguageSchema.parse(language);
  const validatedTemplate = TemplateNameSchema.parse(templateName);
  return getEmailStrings(validatedLanguage, validatedTemplate);
}

/**
 * What a studio calls the document a client signs before enrolling or booking.
 * Never "waiver" (docs/legal/07b): dance studios ask for a health declaration,
 * photographers for a contract, every other studio for a neutral form.
 */
export type FormDocumentKind = 'form' | 'health_declaration' | 'contract';

/** The studio's form, from its own Forms to sign setting (see formDocumentForStudio). */
export function formDocumentForVertical(
  vertical: string | null | undefined,
  healthDeclarations?: boolean | null,
): FormDocumentKind {
  return formDocumentForStudio(vertical, { healthDeclarations });
}

/**
 * Template strings with the document named for the studio's type: the base
 * strings say "form"; email-form-documents-*.json overrides the keys that name
 * it for health declarations and contracts.
 */
export function getEmailStringsForDocument(
  language: Language,
  templateName: EmailTemplateName,
  kind: FormDocumentKind,
): Record<string, unknown> {
  const base = getEmailStrings(language, templateName);
  if (kind === 'form') return base;
  const overrides = wordingFor(language, (wording) => wording.formDocuments[kind]?.[templateName]);
  return overrides ? { ...base, ...overrides } : base;
}

/**
 * Template strings for one studio: the document overlay above, then the
 * photographer's own wording (shoot), the same rule as the app's
 * photographer overlay. Every other studio reads the base wording
 * (project for the studio, booking for the client).
 */
export function getStudioEmailStrings(
  language: Language,
  templateName: EmailTemplateName,
  vertical: string | null | undefined,
  healthDeclarations?: boolean | null,
): Record<string, unknown> {
  const strings = getEmailStringsForDocument(language, templateName, formDocumentForVertical(vertical, healthDeclarations));
  if (vertical !== 'photographer') return strings;
  const overrides = wordingFor(language, (wording) => wording.photographer[templateName]);
  return overrides ? { ...strings, ...overrides } : strings;
}
