import React from 'react';
import { type EmailColorConfig, type EmailFooterStrings } from './BaseEmailTemplate.js';
import type { Language } from '../i18n/languages.js';
interface PaymentReminderEmailProps {
    schoolName: string;
    schoolLogoUrl?: string;
    recipientName: string;
    amountOutstandingFormatted: string;
    enrolledClassName: string;
    dueDate: string;
    paymentUrl: string;
    invoiceId?: string;
    /**
     * Language (REQUIRED) - For i18n and direction computation
     * Direction computed in BaseEmailTemplate from the language list (directionOf)
     */
    language: Language;
    /**
     * Email color configuration (OPTIONAL)
     * Passed from edge function based on tenant config
     */
    colors?: EmailColorConfig;
    footerStrings?: EmailFooterStrings;
    /**
     * Template strings (from i18n + tenant overrides)
     * Schema matches packages/shared/src/i18n/email-templates-*.json
     */
    strings?: {
        preview?: string;
        greeting?: string;
        intro?: string;
        intro_overdue?: string;
        amount_label?: string;
        due_date_label?: string;
        due_date_value?: string;
        payment_details?: string;
        cta_button?: string;
        details_heading?: string;
        class_label?: string;
        sign_off?: string;
        team?: string;
        questions_text?: string;
        payment_methods?: string;
    };
    daysSinceOverdue?: number;
}
/**
 * Payment Reminder Email Template
 * Dunning notice for outstanding class payments
 * Includes payment link and invoice reference
 * Friendly in every case: it may reach someone who has already paid.
 *
 * Adheres to:
 * - SPEC.md 2.1: Direction computed from language in BaseEmailTemplate only
 * - No hardcoded text (uses i18n)
 * - All colors via CSS variables
 */
export default function PaymentReminderEmail({ schoolName, schoolLogoUrl, recipientName, amountOutstandingFormatted, enrolledClassName, dueDate, paymentUrl, invoiceId, language, colors, footerStrings, strings, daysSinceOverdue, }: PaymentReminderEmailProps): React.JSX.Element;
export {};
//# sourceMappingURL=PaymentReminderEmail.d.ts.map