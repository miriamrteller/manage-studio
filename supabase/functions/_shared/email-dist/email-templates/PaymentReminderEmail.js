/* @ts-self-types="./PaymentReminderEmail.d.ts" */
import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { Link, Text, } from '@react-email/components';
import BaseEmailTemplate from './BaseEmailTemplate.js';
import { EmailPrimaryButton } from './primitives/index.js';
/**
 * Default strings (fallback when i18n/overrides not provided)
 * Matches structure in email-templates-en.json
 */
const DEFAULT_STRINGS = {
    preview: "A reminder from {schoolName}",
    greeting: "Hello {recipientName},",
    intro: "Just a friendly reminder about the payment for {description}.",
    intro_overdue: "Just a friendly reminder about the payment of {amount} to {schoolName}.",
    amount_label: "Amount:",
    due_date_label: "Due by:",
    due_date_value: "{dueDate}",
    payment_details: "You can also pay from your account on our website.",
    cta_button: "Pay now",
    questions_text: "Already paid? Thank you, and please ignore this email. If you think it reached you by mistake, or another way of paying would suit you better, just reply and we'll sort it out.",
    payment_methods: "We accept the following payment methods:",
    details_heading: "Payment details",
    class_label: "For:",
    sign_off: "Thank you,",
    team: "The {schoolName} team",
};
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
export default function PaymentReminderEmail({ schoolName, schoolLogoUrl, recipientName, amountOutstandingFormatted, enrolledClassName, dueDate, paymentUrl, invoiceId, language, colors, footerStrings, strings, daysSinceOverdue, }) {
    // Merge provided strings with defaults
    const finalStrings = { ...DEFAULT_STRINGS, ...strings };
    // Determine if account is overdue
    const isOverdue = daysSinceOverdue && daysSinceOverdue > 0;
    // Interpolate dynamic values
    const greeting = (finalStrings.greeting || '').replace('{recipientName}', recipientName);
    const intro = isOverdue
        ? (finalStrings.intro_overdue || '')
            .replace('{schoolName}', schoolName)
            .replace('{amount}', amountOutstandingFormatted)
            .replace('{daysSinceOverdue}', String(daysSinceOverdue || 0))
        : (finalStrings.intro || '')
            .replace('{description}', `${enrolledClassName}`)
            .replace('{enrolledClassName}', enrolledClassName);
    const previewText = (finalStrings.preview || '').replace('{schoolName}', schoolName);
    return (_jsxs(BaseEmailTemplate, { previewText: previewText, schoolName: schoolName, schoolLogoUrl: schoolLogoUrl, language: language, colors: colors, footerStrings: footerStrings, children: [_jsx(Text, { style: {
                    fontSize: '16px',
                    marginBottom: '10px',
                }, children: greeting }), _jsx(Text, { style: {
                    fontSize: '16px',
                    marginBottom: '20px',
                    color: isOverdue ? 'var(--email-accent)' : undefined,
                    fontWeight: isOverdue ? '600' : undefined,
                    lineHeight: '1.6',
                }, children: intro }), _jsxs("div", { style: {
                    backgroundColor: '#f0f9ff',
                    padding: '20px',
                    borderRadius: '8px',
                    marginBottom: '25px',
                    borderLeft: '4px solid var(--email-accent)',
                }, children: [_jsx(Text, { style: {
                            fontSize: '14px',
                            fontWeight: '600',
                            margin: '0 0 15px 0',
                        }, children: finalStrings.details_heading || DEFAULT_STRINGS.details_heading }), _jsxs(Text, { style: {
                            fontSize: '14px',
                            margin: '8px 0',
                        }, children: [_jsx("strong", { children: finalStrings.amount_label || DEFAULT_STRINGS.amount_label }), ' ', _jsx("span", { style: { fontSize: '18px', fontWeight: 'bold' }, children: amountOutstandingFormatted })] }), invoiceId && (_jsxs(Text, { style: {
                            fontSize: '14px',
                            margin: '8px 0',
                        }, children: [_jsx("strong", { children: "Invoice ID:" }), " ", invoiceId] })), _jsxs(Text, { style: {
                            fontSize: '14px',
                            margin: '8px 0',
                        }, children: [_jsx("strong", { children: finalStrings.due_date_label || DEFAULT_STRINGS.due_date_label }), " ", dueDate] }), _jsxs(Text, { style: {
                            fontSize: '14px',
                            margin: '8px 0',
                        }, children: [_jsx("strong", { children: finalStrings.class_label || DEFAULT_STRINGS.class_label }), " ", enrolledClassName] })] }), _jsx(EmailPrimaryButton, { href: paymentUrl, children: finalStrings.cta_button || DEFAULT_STRINGS.cta_button }), _jsx(Text, { style: {
                    fontSize: '14px',
                    marginBottom: '15px',
                    color: 'var(--email-neutral)',
                    lineHeight: '1.6',
                }, children: finalStrings.payment_details || DEFAULT_STRINGS.payment_details }), _jsx("div", { style: {
                    backgroundColor: '#f3f4f6',
                    padding: '12px',
                    borderRadius: '4px',
                    marginBottom: '25px',
                    wordBreak: 'break-all',
                }, children: _jsx(Link, { href: paymentUrl, style: {
                        color: 'var(--email-primary)',
                        textDecoration: 'underline',
                        fontSize: '12px',
                    }, children: paymentUrl }) }), _jsx(Text, { style: {
                    fontSize: '14px',
                    marginBottom: '10px',
                    color: 'var(--email-neutral)',
                    lineHeight: '1.6',
                }, children: finalStrings.questions_text || DEFAULT_STRINGS.questions_text }), _jsxs(Text, { style: {
                    fontSize: '14px',
                    marginBottom: '10px',
                    color: 'var(--email-neutral)',
                }, children: [finalStrings.sign_off || DEFAULT_STRINGS.sign_off, _jsx("br", {}), (finalStrings.team || DEFAULT_STRINGS.team).replace('{schoolName}', schoolName)] })] }));
}
