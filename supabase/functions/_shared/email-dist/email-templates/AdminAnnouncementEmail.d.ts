import React from 'react';
import { type EmailColorConfig, type EmailFooterStrings } from './BaseEmailTemplate.js';
import type { Language } from '../i18n/languages.js';
interface AdminAnnouncementEmailProps {
    schoolName: string;
    schoolLogoUrl?: string;
    language: Language;
    colors?: EmailColorConfig;
    footerStrings?: EmailFooterStrings;
    strings?: {
        preview?: string;
    };
    subject: string;
    body: string;
}
export default function AdminAnnouncementEmail({ schoolName, schoolLogoUrl, language, colors, footerStrings, strings, subject, body, }: AdminAnnouncementEmailProps): React.JSX.Element;
export {};
//# sourceMappingURL=AdminAnnouncementEmail.d.ts.map