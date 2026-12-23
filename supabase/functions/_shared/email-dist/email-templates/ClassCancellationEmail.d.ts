import React from 'react';
import { type EmailColorConfig, type EmailFooterStrings } from './BaseEmailTemplate.js';
import type { Language } from '../i18n/languages.js';
interface ClassCancellationEmailProps {
    schoolName: string;
    schoolLogoUrl?: string;
    recipientName: string;
    cancelledClassName: string;
    /** Why the place ended, already in the email's language (e.g. payment not completed in time). */
    cancellationReason?: string;
    language: Language;
    colors?: EmailColorConfig;
    footerStrings?: EmailFooterStrings;
    /** From email-templates-{en,he}.json (class_cancellation). */
    strings?: {
        preview?: string;
        greeting?: string;
        announcement?: string;
        cancellation_reason_label?: string;
        contact_note?: string;
    };
}
/**
 * Sent when a client's place ends because the class was not paid in time
 * (run-enrolment-payment-dunning, last step). It promises nothing the app does
 * not do: no refund, no make-up credit.
 */
export default function ClassCancellationEmail({ schoolName, schoolLogoUrl, recipientName, cancelledClassName, cancellationReason, language, colors, footerStrings, strings, }: ClassCancellationEmailProps): React.JSX.Element;
export {};
//# sourceMappingURL=ClassCancellationEmail.d.ts.map