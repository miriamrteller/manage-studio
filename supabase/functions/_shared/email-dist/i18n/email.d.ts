/**
 * Email i18n Loader
 * Loads email template strings from i18n JSON files
 * Non-async (synchronous) for use in Supabase Edge Functions
 * Adheres to SPEC.md 1.9.1: No hard-coded UI strings
 */
import { type Language } from './languages.js';
import { type EmailTemplateName } from './email-wording.js';
export { EMAIL_TEMPLATE_NAMES, getEmailStrings, type EmailTemplateName } from './email-wording.js';
/**
 * Get base footer strings (shared across all templates)
 * @param language - a language from the language list (languages.ts)
 * @returns Footer string object
 */
export declare function getEmailFooterStrings(language: Language): Record<string, unknown>;
/**
 * Validate that a template name is supported
 * @param templateName - Template name to validate
 * @returns true if template is supported
 */
export declare function isValidTemplateName(templateName: unknown): templateName is EmailTemplateName;
/**
 * Get all available template names
 * @returns Array of valid template names
 */
export declare function getAvailableTemplates(): EmailTemplateName[];
/**
 * Interpolate variables in template strings
 * Replaces {variableName} with corresponding values
 * Example: interpolate("Hello {name}", { name: "Alice" }) → "Hello Alice"
 * @param template - Template string with {variableName} placeholders
 * @param variables - Object with variable values
 * @returns Interpolated string
 */
export declare function interpolateTemplate(template: string, variables: Record<string, string | number>): string;
/**
 * Validate and get email strings with type safety
 * Throws if input is invalid
 */
export declare function getEmailStringsValidated(language: unknown, templateName: unknown): Record<string, unknown>;
/**
 * What a studio calls the document a client signs before enrolling or booking.
 * Never "waiver" (docs/legal/07b): dance studios ask for a health declaration,
 * photographers for a contract, every other studio for a neutral form.
 */
export type FormDocumentKind = 'form' | 'health_declaration' | 'contract';
/** The studio's form, from its own Forms to sign setting (see formDocumentForStudio). */
export declare function formDocumentForVertical(vertical: string | null | undefined, healthDeclarations?: boolean | null): FormDocumentKind;
/**
 * Template strings with the document named for the studio's type: the base
 * strings say "form"; email-form-documents-*.json overrides the keys that name
 * it for health declarations and contracts.
 */
export declare function getEmailStringsForDocument(language: Language, templateName: EmailTemplateName, kind: FormDocumentKind): Record<string, unknown>;
/**
 * Template strings for one studio: the document overlay above, then the
 * photographer's own wording (shoot), the same rule as the app's
 * photographer overlay. Every other studio reads the base wording
 * (project for the studio, booking for the client).
 */
export declare function getStudioEmailStrings(language: Language, templateName: EmailTemplateName, vertical: string | null | undefined, healthDeclarations?: boolean | null): Record<string, unknown>;
//# sourceMappingURL=email.d.ts.map