import { EMAIL_TEMPLATE_NAMES, type EmailTemplateName } from '../i18n/email.js';
import type { Language } from '../i18n/languages.js';
export type { EmailTemplateName, Language };
export { EMAIL_TEMPLATE_NAMES };
export declare function isSupportedEmailTemplate(name: string): name is EmailTemplateName;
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
    /**
     * The studio's vertical (tenants.skin). Names the document a client signs:
     * health declaration (dance), contract (photographer) or form (others).
     */
    vertical?: string | null;
    /** Template-specific fields (snake_case from edge payloads) */
    variables?: Record<string, unknown>;
    subject?: string;
}
export interface RenderEmailTemplateResult {
    html: string;
    subject: string;
}
/**
 * Render a React Email template to HTML + subject line.
 */
export declare function renderEmailTemplate(input: RenderEmailTemplateInput): Promise<RenderEmailTemplateResult>;
//# sourceMappingURL=render-template.d.ts.map