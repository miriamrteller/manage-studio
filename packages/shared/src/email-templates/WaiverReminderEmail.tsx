import React from 'react';
import { Button, Text } from '@react-email/components';
import BaseEmailTemplate, { type EmailColorConfig, type EmailFooterStrings } from './BaseEmailTemplate.js';
import { localeFor } from '../format.js';
import type { Language } from '../i18n/languages.js';

interface WaiverReminderEmailProps {
  schoolName: string;
  schoolLogoUrl?: string;
  language: Language;
  colors?: EmailColorConfig;
  footerStrings?: EmailFooterStrings;
  strings?: {
    subject?: string;
    subject_urgent?: string;
    preview?: string;
    greeting?: string;
    body?: string;
    body_urgent?: string;
    waiver_warning?: string;
    cta?: string;
    link_expires?: string;
    deadline_note?: string;
    cancellation_warning?: string;
  };
  recipientName: string;
  className: string;
  /** URL for signing the waiver — a freshly generated magic link */
  signUrl: string;
  /** ISO string of the waiver deadline */
  deadlineDate: string;
  /** true = 48h reminder (most urgent); false = 5-day reminder (first notice) */
  isUrgent: boolean;
}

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

export default function WaiverReminderEmail({
  schoolName,
  schoolLogoUrl,
  language,
  colors,
  footerStrings,
  strings,
  recipientName,
  className,
  signUrl,
  deadlineDate,
  isUrgent,
}: WaiverReminderEmailProps) {
  const s = { ...DEFAULT_STRINGS, ...strings };

  const greeting = s.greeting.replace('{recipientName}', recipientName);
  const bodyText = (isUrgent ? s.body_urgent : s.body).replace('{className}', className);

  const formattedDeadline = new Date(deadlineDate).toLocaleDateString(
    localeFor(language),
    { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' },
  );

  // Same calm colours for both reminders: a red "final" box reads as a telling-off.
  const borderColor = '#f59e0b';
  const bgColor = '#fef3c7';
  const headingColor = '#92400e';
  const textColor = '#78350f';

  return (
    <BaseEmailTemplate
      previewText={s.preview.replace('{className}', className)}
      schoolName={schoolName}
      schoolLogoUrl={schoolLogoUrl}
      language={language}
      colors={colors}
      footerStrings={footerStrings}
    >
      <Text style={{ fontSize: '16px', marginBottom: '10px' }}>{greeting}</Text>
      <Text style={{ fontSize: '16px', marginBottom: '20px', lineHeight: '1.6' }}>
        {bodyText}
      </Text>

      <div
        style={{
          backgroundColor: bgColor,
          border: `2px solid ${borderColor}`,
          borderRadius: '8px',
          padding: '20px',
          marginBottom: '24px',
        }}
      >
        <Text
          style={{
            fontSize: '14px',
            color: textColor,
            lineHeight: '1.6',
            margin: '0 0 16px 0',
          }}
        >
          {s.waiver_warning}
        </Text>

        <div style={{ textAlign: 'center', marginBottom: '12px' }}>
          <Button
            href={signUrl}
            style={{
              backgroundColor: '#b45309',
              color: '#ffffff',
              padding: '12px 28px',
              borderRadius: '6px',
              textDecoration: 'none',
              display: 'inline-block',
              fontWeight: '700',
              fontSize: '15px',
            }}
          >
            {s.cta}
          </Button>
        </div>

        <Text style={{ fontSize: '12px', color: headingColor, margin: '0 0 8px 0' }}>
          {s.link_expires}
        </Text>

        <Text style={{ fontSize: '13px', color: textColor, margin: '0 0 4px 0' }}>
          {s.deadline_note.replace('{deadlineDate}', formattedDeadline)}
        </Text>
        <Text style={{ fontSize: '13px', color: textColor, margin: 0 }}>
          {s.cancellation_warning}
        </Text>
      </div>
    </BaseEmailTemplate>
  );
}
