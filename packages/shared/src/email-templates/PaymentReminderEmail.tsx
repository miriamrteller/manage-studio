import React from 'react';
import {
  Link,
  Text,
} from '@react-email/components';
import BaseEmailTemplate, { type EmailColorConfig, type EmailFooterStrings } from './BaseEmailTemplate.js';
import { EmailPrimaryButton } from './primitives/index.js';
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
export default function PaymentReminderEmail({
  schoolName,
  schoolLogoUrl,
  recipientName,
  amountOutstandingFormatted,
  enrolledClassName,
  dueDate,
  paymentUrl,
  invoiceId,
  language,
  colors,
  footerStrings,
  strings,
  daysSinceOverdue,
}: PaymentReminderEmailProps) {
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


  return (
    <BaseEmailTemplate
      previewText={previewText}
      schoolName={schoolName}
      schoolLogoUrl={schoolLogoUrl}
      language={language}
      colors={colors}
      footerStrings={footerStrings}
    >
      <Text
        style={{
          fontSize: '16px',
          marginBottom: '10px',
        }}
      >
        {greeting}
      </Text>

      <Text
        style={{
          fontSize: '16px',
          marginBottom: '20px',
          color: isOverdue ? 'var(--email-accent)' : undefined,
          fontWeight: isOverdue ? '600' : undefined,
          lineHeight: '1.6',
        }}
      >
        {intro}
      </Text>

      {/* Payment details card */}
      <div
        style={{
          backgroundColor: '#f0f9ff',
          padding: '20px',
          borderRadius: '8px',
          marginBottom: '25px',
          borderLeft: '4px solid var(--email-accent)',
        }}
      >
        <Text
          style={{
            fontSize: '14px',
            fontWeight: '600',
            margin: '0 0 15px 0',
          }}
        >
          {finalStrings.details_heading || DEFAULT_STRINGS.details_heading}
        </Text>

        <Text
          style={{
            fontSize: '14px',
            margin: '8px 0',
          }}
        >
          <strong>{finalStrings.amount_label || DEFAULT_STRINGS.amount_label}</strong>{' '}
          <span style={{ fontSize: '18px', fontWeight: 'bold' }}>
            {amountOutstandingFormatted}
          </span>
        </Text>

        {invoiceId && (
          <Text
            style={{
              fontSize: '14px',
              margin: '8px 0',
            }}
          >
            <strong>Invoice ID:</strong> {invoiceId}
          </Text>
        )}

        <Text
          style={{
            fontSize: '14px',
            margin: '8px 0',
          }}
        >
          <strong>{finalStrings.due_date_label || DEFAULT_STRINGS.due_date_label}</strong> {dueDate}
        </Text>

        <Text
          style={{
            fontSize: '14px',
            margin: '8px 0',
          }}
        >
          <strong>{finalStrings.class_label || DEFAULT_STRINGS.class_label}</strong> {enrolledClassName}
        </Text>
      </div>

      <EmailPrimaryButton href={paymentUrl}>
        {finalStrings.cta_button || DEFAULT_STRINGS.cta_button}
      </EmailPrimaryButton>

      <Text
        style={{
          fontSize: '14px',
          marginBottom: '15px',
          color: 'var(--email-neutral)',
          lineHeight: '1.6',
        }}
      >
        {finalStrings.payment_details || DEFAULT_STRINGS.payment_details}
      </Text>

      <div
        style={{
          backgroundColor: '#f3f4f6',
          padding: '12px',
          borderRadius: '4px',
          marginBottom: '25px',
          wordBreak: 'break-all',
        }}
      >
        <Link
          href={paymentUrl}
          style={{
            color: 'var(--email-primary)',
            textDecoration: 'underline',
            fontSize: '12px',
          }}
        >
          {paymentUrl}
        </Link>
      </div>


      <Text
        style={{
          fontSize: '14px',
          marginBottom: '10px',
          color: 'var(--email-neutral)',
          lineHeight: '1.6',
        }}
      >
        {finalStrings.questions_text || DEFAULT_STRINGS.questions_text}
      </Text>

      <Text
        style={{
          fontSize: '14px',
          marginBottom: '10px',
          color: 'var(--email-neutral)',
        }}
      >
        {finalStrings.sign_off || DEFAULT_STRINGS.sign_off}
        <br />
        {(finalStrings.team || DEFAULT_STRINGS.team).replace('{schoolName}', schoolName)}
      </Text>
    </BaseEmailTemplate>
  );
}
