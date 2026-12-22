import React from 'react';
import { type EmailColorConfig, type EmailFooterStrings } from './BaseEmailTemplate.js';
import type { Language } from '../i18n/languages.js';
interface EnrolmentAgeReviewDeclinedEmailProps {
    schoolName: string;
    schoolLogoUrl?: string;
    language: Language;
    colors?: EmailColorConfig;
    footerStrings?: EmailFooterStrings;
    strings?: {
        subject?: string;
        preview?: string;
        greeting?: string;
        body?: string;
        reason_label?: string;
        footer_note?: string;
    };
    recipientName: string;
    studentName: string;
    className: string;
    declineReason?: string;
}
export default function EnrolmentAgeReviewDeclinedEmail({ schoolName, schoolLogoUrl, language, colors, footerStrings, strings, recipientName, studentName, className, declineReason, }: EnrolmentAgeReviewDeclinedEmailProps): React.JSX.Element;
export {};
//# sourceMappingURL=EnrolmentAgeReviewDeclinedEmail.d.ts.map