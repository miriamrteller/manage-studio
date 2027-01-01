import React from 'react';
import type { Language } from '../i18n/languages.js';
/**
 * Email color configuration
 * All colors default to CSS variables with hex fallbacks
 * Adheres to SPEC.md 1.12: Tenant branding separate from code
 */
export interface EmailColorConfig {
    primary: string;
    accent: string;
    text: string;
    bg: string;
    neutral: string;
}
export interface EmailFooterStrings {
    copyright?: string;
    /** The © year; shells pass EMAIL_YEAR_PLACEHOLDER so it is filled in when sent. */
    year?: string;
    automated_notice?: string;
}
/**
 * Base email template properties
 * Follows schema-first approach from SPEC.md 1.13
 * All string props should eventually come from i18n (external to this component)
 */
interface BaseEmailTemplateProps {
    previewText: string;
    children: React.ReactNode;
    schoolName: string;
    schoolLogoUrl?: string;
    /**
     * Language (REQUIRED) - Used for i18n and computing direction
     * Direction is computed from this with directionOf (language list)
     */
    language: Language;
    /**
     * Color configuration object (OPTIONAL)
     * If not provided, uses defaults
     */
    colors?: EmailColorConfig;
    /**
     * Footer strings (from i18n base.footer + tenant overrides)
     */
    footerStrings?: EmailFooterStrings;
    /**
     * Brand gradient on the header band, primary button and code (default). Off =
     * the flat primary colour.
     */
    gradient?: boolean;
    /**
     * Colour the gradient shifts toward. Defaults to the studio's accent;
     * OpalSwift's own emails pass its purple.
     */
    gradientAnchor?: string;
}
/**
 * Base email template component
 * Provides consistent branding, header/footer, and RTL support
 */
export default function BaseEmailTemplate({ previewText, children, schoolName, schoolLogoUrl, language, colors, footerStrings, gradient, gradientAnchor, }: BaseEmailTemplateProps): React.JSX.Element;
export {};
//# sourceMappingURL=BaseEmailTemplate.d.ts.map