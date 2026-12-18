import React from 'react';
import { Text } from '@react-email/components';
import BaseEmailTemplate, { type EmailColorConfig, type EmailFooterStrings } from './BaseEmailTemplate.js';
import { EmailDetailsTable } from './primitives/EmailDetailsTable.js';
import { EmailPrimaryButton } from './primitives/index.js';
import type { Language } from '../i18n/languages.js';

interface EnrolmentAgeReviewRequestedEmailProps {
  schoolName: string;
  schoolLogoUrl?: string;
  language: Language;
  colors?: EmailColorConfig;
  footerStrings?: EmailFooterStrings;
  strings?: {
    subject?: string;
    preview?: string;
    greeting?: string;
    intro?: string;
    student_label?: string;
    class_label?: string;
    age_label?: string;
    note_label?: string;
    cta_button?: string;
  };
  studentName: string;
  className: string;
  studentAge?: number | string;
  classAgeRange?: string;
  parentNote: string;
  reviewUrl: string;
}

const DEFAULT_STRINGS = {
  subject: 'Age review requested — {studentName}',
  preview: 'A parent requested studio review for {className}',
  greeting: 'Hello,',
  intro: 'A parent has requested studio review for an age-ineligible enrolment.',
  student_label: 'Student',
  class_label: 'Class',
  age_label: 'Age at season start / class range',
  note_label: 'Parent note',
  cta_button: 'Review request',
};

export default function EnrolmentAgeReviewRequestedEmail({
  schoolName,
  schoolLogoUrl,
  language,
  colors,
  footerStrings,
  strings,
  studentName,
  className,
  studentAge,
  classAgeRange,
  parentNote,
  reviewUrl,
}: EnrolmentAgeReviewRequestedEmailProps) {
  const s = { ...DEFAULT_STRINGS, ...strings };
  const ageDisplay =
    studentAge != null && classAgeRange
      ? `${studentAge} / ${classAgeRange}`
      : studentAge != null
        ? String(studentAge)
        : classAgeRange ?? '—';

  const rows = [
    { label: s.student_label, value: studentName },
    { label: s.class_label, value: className },
    { label: s.age_label, value: ageDisplay },
    { label: s.note_label, value: parentNote },
  ];

  return (
    <BaseEmailTemplate
      previewText={s.preview.replace('{className}', className).replace('{studentName}', studentName)}
      schoolName={schoolName}
      schoolLogoUrl={schoolLogoUrl}
      language={language}
      colors={colors}
      footerStrings={footerStrings}
    >
      <Text style={{ fontSize: '16px', marginBottom: '10px' }}>{s.greeting}</Text>
      <Text style={{ fontSize: '16px', marginBottom: '20px', lineHeight: '1.6' }}>{s.intro}</Text>
      <EmailDetailsTable heading={s.class_label} rows={rows} />
      <EmailPrimaryButton href={reviewUrl}>
        {s.cta_button}
      </EmailPrimaryButton>
    </BaseEmailTemplate>
  );
}
