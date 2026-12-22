import React from 'react';
import { type EmailColorConfig, type EmailFooterStrings } from '../BaseEmailTemplate.js';
import type { Language } from '../../i18n/languages.js';
/**
 * Shared body for the photographer automatic emails (quote sent, booking
 * confirmed, shoot reminder, thank-you, gallery ready). Every value is a
 * plain string so the Deno shell builder can swap in {{MS_*}} placeholders.
 */
export interface ShootEmailCommonProps {
    schoolName: string;
    schoolLogoUrl?: string;
    language: Language;
    colors?: EmailColorConfig;
    footerStrings?: EmailFooterStrings;
    strings?: Record<string, unknown>;
}
export interface ShootEmailRow {
    labelKey: string;
    value: string;
}
/** A numbered "next step" with its own button (e.g. sign, then pay). */
export interface ShootEmailStep {
    textKey: string;
    ctaKey: string;
    href: string;
}
interface ShootEmailLayoutProps extends ShootEmailCommonProps {
    defaults: Record<string, string>;
    values: Record<string, string>;
    rows?: ShootEmailRow[];
    ctaHref?: string;
    /** String key for the body paragraph (default 'body'). */
    bodyKey?: string;
    steps?: ShootEmailStep[];
}
export default function ShootEmailLayout({ schoolName, schoolLogoUrl, language, colors, footerStrings, strings, defaults, values, rows, ctaHref, bodyKey, steps, }: ShootEmailLayoutProps): React.JSX.Element;
export {};
//# sourceMappingURL=ShootEmailLayout.d.ts.map