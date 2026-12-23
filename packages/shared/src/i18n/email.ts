/**
 * Email i18n Loader
 * Loads email template strings from i18n JSON files
 * Non-async (synchronous) for use in Supabase Edge Functions
 * Adheres to SPEC.md 1.9.1: No hard-coded UI strings
 */

import { z } from 'zod';
import { SUPPORTED_LANGUAGES, type Language } from './languages.js';
import { formDocumentForStudio } from '../legal/signed-template.js';
import { EMAIL_TEMPLATE_NAMES, getEmailStrings, wordingFor, type EmailTemplateName } from './email-wording.js';

export { EMAIL_TEMPLATE_NAMES, getEmailStrings, type EmailTemplateName } from './email-wording.js';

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
