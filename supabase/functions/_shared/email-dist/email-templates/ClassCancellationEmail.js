/* @ts-self-types="./ClassCancellationEmail.d.ts" */
import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { Text } from '@react-email/components';
import BaseEmailTemplate from './BaseEmailTemplate.js';
const DEFAULT_STRINGS = {
    preview: 'About your place in {className}',
    greeting: 'Hi {recipientName},',
    announcement: 'Your place in {className} has now ended.',
    cancellation_reason_label: 'Reason:',
    contact_note: "We'd love to see you, so if you'd still like to join, just reply or enrol again. If you think this reached you by mistake, or you've already paid, just reply and we'll sort it out.",
};
/**
 * Sent when a client's place ends because the class was not paid in time
 * (run-enrolment-payment-dunning, last step). It promises nothing the app does
 * not do: no refund, no make-up credit.
 */
export default function ClassCancellationEmail({ schoolName, schoolLogoUrl, recipientName, cancelledClassName, cancellationReason, language, colors, footerStrings, strings, }) {
    const s = { ...DEFAULT_STRINGS, ...strings };
    return (_jsxs(BaseEmailTemplate, { previewText: s.preview.replace('{className}', cancelledClassName), schoolName: schoolName, schoolLogoUrl: schoolLogoUrl, language: language, colors: colors, footerStrings: footerStrings, children: [_jsx(Text, { style: { fontSize: '16px', marginBottom: '10px' }, children: s.greeting.replace('{recipientName}', recipientName) }), _jsx(Text, { style: { fontSize: '16px', marginBottom: '20px', lineHeight: '1.6' }, children: s.announcement.replace('{className}', cancelledClassName) }), cancellationReason && (_jsxs(Text, { style: { fontSize: '14px', marginBottom: '20px', color: 'var(--email-neutral)' }, children: [_jsx("strong", { children: s.cancellation_reason_label }), " ", cancellationReason] })), _jsx(Text, { style: { fontSize: '14px', color: '#6b7280', lineHeight: '1.6' }, children: s.contact_note })] }));
}
