import React from 'react';
import { Text } from '@react-email/components';
import BaseEmailTemplate, { type EmailColorConfig, type EmailFooterStrings } from './BaseEmailTemplate.js';
import type { Language } from '../i18n/languages.js';

interface WaiverCancelledEmailProps {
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
    refund_note?: string;
    contact_note?: string;
  };
  recipientName: string;
  className: string;
  /** e.g. "A full refund has been issued to your original payment method." or "No payment was taken." */
  refundNote: string;
}

// [[LAWYER: confirm]] wording of this email (docs/legal/AWAITING-LAWYER-REVIEW.md row 61).
const DEFAULT_STRINGS = {
  subject: "Your place in {className}",
  preview: "About your place in {className}",
  greeting: "Hi {recipientName},",
  body: "We didn't receive the payment or the signed form for {className}, so the place has been freed up.",
  refund_note: "{refundNote}",
  contact_note: "We'd love to see you, so if you'd still like to join, just reply or enrol again. If you think this reached you by mistake, just reply and we'll sort it out.",
};

export default function WaiverCancelledEmail({
  schoolName,
  schoolLogoUrl,
  language,
  colors,
  footerStrings,
  strings,
  recipientName,
  className,
  refundNote,
}: WaiverCancelledEmailProps) {
  const s = { ...DEFAULT_STRINGS, ...strings };

  return (
    <BaseEmailTemplate
      previewText={s.preview.replace('{className}', className)}
      schoolName={schoolName}
      schoolLogoUrl={schoolLogoUrl}
      language={language}
      colors={colors}
      footerStrings={footerStrings}
    >
      <Text style={{ fontSize: '16px', marginBottom: '10px' }}>
        {s.greeting.replace('{recipientName}', recipientName)}
      </Text>

      <Text style={{ fontSize: '16px', marginBottom: '20px', lineHeight: '1.6' }}>
        {s.body.replace('{className}', className)}
      </Text>

      <div
        style={{
          backgroundColor: '#fee2e2',
          border: '2px solid #dc2626',
          borderRadius: '8px',
          padding: '16px',
          marginBottom: '20px',
        }}
      >
        <Text style={{ fontSize: '14px', color: '#7f1d1d', margin: 0 }}>
          {s.refund_note.replace('{refundNote}', refundNote)}
        </Text>
      </div>

      <Text style={{ fontSize: '14px', color: '#6b7280', lineHeight: '1.6' }}>
        {s.contact_note}
      </Text>
    </BaseEmailTemplate>
  );
}
