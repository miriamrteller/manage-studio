import { EMAIL_TEMPLATE_NAMES, type EmailTemplateName } from '../i18n/email.js';
import type { Language } from '../i18n/languages.js';
import type { StudioWords } from '../config/studio-words.js';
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
/**
 * Render a React Email template to HTML + subject line.
 */
export declare function renderEmailTemplate(input: RenderEmailTemplateInput): Promise<RenderEmailTemplateResult>;
//# sourceMappingURL=render-template.d.ts.map