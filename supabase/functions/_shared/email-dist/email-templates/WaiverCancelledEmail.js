/* @ts-self-types="./WaiverCancelledEmail.d.ts" */
import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { Text } from '@react-email/components';
import BaseEmailTemplate from './BaseEmailTemplate.js';
// [[LAWYER: confirm]] wording of this email (docs/legal/AWAITING-LAWYER-REVIEW.md row 61).
const DEFAULT_STRINGS = {
    subject: "Your place in {className}",
    preview: "About your place in {className}",
    greeting: "Hi {recipientName},",
    body: "We didn't receive the payment or the signed form for {className}, so the place has been freed up.",
    refund_note: "{refundNote}",
    contact_note: "We'd love to see you, so if you'd still like to join, just reply or enrol again. If you think this reached you by mistake, just reply and we'll sort it out.",
};
export default function WaiverCancelledEmail({ schoolName, schoolLogoUrl, language, colors, footerStrings, strings, recipientName, className, refundNote, }) {
    const s = { ...DEFAULT_STRINGS, ...strings };
    return (_jsxs(BaseEmailTemplate, { previewText: s.preview.replace('{className}', className), schoolName: schoolName, schoolLogoUrl: schoolLogoUrl, language: language, colors: colors, footerStrings: footerStrings, children: [_jsx(Text, { style: { fontSize: '16px', marginBottom: '10px' }, children: s.greeting.replace('{recipientName}', recipientName) }), _jsx(Text, { style: { fontSize: '16px', marginBottom: '20px', lineHeight: '1.6' }, children: s.body.replace('{className}', className) }), _jsx("div", { style: {
                    backgroundColor: '#fee2e2',
                    border: '2px solid #dc2626',
                    borderRadius: '8px',
                    padding: '16px',
                    marginBottom: '20px',
                }, children: _jsx(Text, { style: { fontSize: '14px', color: '#7f1d1d', margin: 0 }, children: s.refund_note.replace('{refundNote}', refundNote) }) }), _jsx(Text, { style: { fontSize: '14px', color: '#6b7280', lineHeight: '1.6' }, children: s.contact_note })] }));
}
