/* @ts-self-types="./WaiverReminderEmail.d.ts" */
import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { Button, Text } from '@react-email/components';
import BaseEmailTemplate from './BaseEmailTemplate.js';
import { localeFor } from '../format.js';
// [[LAWYER: confirm]] wording of the form reminders (docs/legal/AWAITING-LAWYER-REVIEW.md row 61).
const DEFAULT_STRINGS = {
    subject: "A reminder: your form for {className}",
    subject_urgent: "A last reminder: your form for {className}",
    preview: "One more step: your form",
    greeting: "Hi {recipientName},",
    body: "A quick reminder about the form for {className}. The studio just needs it signed, and it only takes a minute.",
    body_urgent: "A last reminder about the form for {className}. The studio just needs it signed, and it only takes a minute.",
    waiver_warning: "Please sign the studio's form with the button below.",
    cta: "Sign the form",
    link_expires: "The button works for 1 hour. After that, open the link and enter your email, and we'll send you a new one.",
    deadline_note: "Please sign it by {deadlineDate}.",
    cancellation_warning: "Already signed? Thank you, and please ignore this email. If you think it reached you by mistake, just reply and we'll sort it out.",
};
export default function WaiverReminderEmail({ schoolName, schoolLogoUrl, language, colors, footerStrings, strings, recipientName, className, signUrl, deadlineDate, isUrgent, }) {
    const s = { ...DEFAULT_STRINGS, ...strings };
    const greeting = s.greeting.replace('{recipientName}', recipientName);
    const bodyText = (isUrgent ? s.body_urgent : s.body).replace('{className}', className);
    const formattedDeadline = new Date(deadlineDate).toLocaleDateString(localeFor(language), { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
    // Same calm colours for both reminders: a red "final" box reads as a telling-off.
    const borderColor = '#f59e0b';
    const bgColor = '#fef3c7';
    const headingColor = '#92400e';
    const textColor = '#78350f';
    return (_jsxs(BaseEmailTemplate, { previewText: s.preview.replace('{className}', className), schoolName: schoolName, schoolLogoUrl: schoolLogoUrl, language: language, colors: colors, footerStrings: footerStrings, children: [_jsx(Text, { style: { fontSize: '16px', marginBottom: '10px' }, children: greeting }), _jsx(Text, { style: { fontSize: '16px', marginBottom: '20px', lineHeight: '1.6' }, children: bodyText }), _jsxs("div", { style: {
                    backgroundColor: bgColor,
                    border: `2px solid ${borderColor}`,
                    borderRadius: '8px',
                    padding: '20px',
                    marginBottom: '24px',
                }, children: [_jsx(Text, { style: {
                            fontSize: '14px',
                            color: textColor,
                            lineHeight: '1.6',
                            margin: '0 0 16px 0',
                        }, children: s.waiver_warning }), _jsx("div", { style: { textAlign: 'center', marginBottom: '12px' }, children: _jsx(Button, { href: signUrl, style: {
                                backgroundColor: '#b45309',
                                color: '#ffffff',
                                padding: '12px 28px',
                                borderRadius: '6px',
                                textDecoration: 'none',
                                display: 'inline-block',
                                fontWeight: '700',
                                fontSize: '15px',
                            }, children: s.cta }) }), _jsx(Text, { style: { fontSize: '12px', color: headingColor, margin: '0 0 8px 0' }, children: s.link_expires }), _jsx(Text, { style: { fontSize: '13px', color: textColor, margin: '0 0 4px 0' }, children: s.deadline_note.replace('{deadlineDate}', formattedDeadline) }), _jsx(Text, { style: { fontSize: '13px', color: textColor, margin: 0 }, children: s.cancellation_warning })] })] }));
}
