import React from 'react';
import { Text } from '@react-email/components';
import BaseEmailTemplate, { type EmailColorConfig, type EmailFooterStrings } from './BaseEmailTemplate.js';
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

const DEFAULT_STRINGS = {
  preview: 'About your place in {className}',
  greeting: 'Hi {recipientName},',
  announcement: 'Your place in {className} has now ended.',
  cancellation_reason_label: 'Reason:',
  contact_note:
    "We'd love to see you, so if you'd still like to join, just reply or enrol again. If you think this reached you by mistake, or you've already paid, just reply and we'll sort it out.",
};

/**
 * Sent when a client's place ends because the class was not paid in time
 * (run-enrolment-payment-dunning, last step). It promises nothing the app does
 * not do: no refund, no make-up credit.
 */
export default function ClassCancellationEmail({
  schoolName,
  schoolLogoUrl,
  recipientName,
  cancelledClassName,
  cancellationReason,
  language,
  colors,
  footerStrings,
  strings,
}: ClassCancellationEmailProps) {
  const s = { ...DEFAULT_STRINGS, ...strings };

  return (
    <BaseEmailTemplate
      previewText={s.preview.replace('{className}', cancelledClassName)}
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
        {s.announcement.replace('{className}', cancelledClassName)}
      </Text>

      {cancellationReason && (
        <Text style={{ fontSize: '14px', marginBottom: '20px', color: 'var(--email-neutral)' }}>
          <strong>{s.cancellation_reason_label}</strong> {cancellationReason}
        </Text>
      )}

      <Text style={{ fontSize: '14px', color: '#6b7280', lineHeight: '1.6' }}>
        {s.contact_note}
      </Text>
    </BaseEmailTemplate>
  );
}
