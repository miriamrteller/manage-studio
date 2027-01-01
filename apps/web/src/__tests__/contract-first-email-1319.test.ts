/**
 * #1319: the first contract email a studio sends was drawn with the reminder template, so the
 * client's first email said "A reminder: your contract for ..." and "A quick reminder about the
 * contract". It looked like a reminder sent 30 seconds after the contract. The first email now
 * has a first-send subject and the words the studio sees in Edit words (or its own).
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { contractLinkWords } from '../../../../supabase/functions/_shared/jobs/contract-sign-link.ts';
import { renderWaiverReminderHtml } from '../../../../supabase/functions/_shared/render-waiver-reminder-email.ts';
import { applyOwnWordsToShell } from '../../../../supabase/functions/_shared/own-email-words.ts';

const root = resolve(__dirname, '../../../..');
const REMINDER = /remind|תזכורת/i;

const shell = (language: 'en' | 'he') =>
  renderWaiverReminderHtml({
    language, schoolName: 'Studio', vertical: 'photographer', recipientName: 'Dana', className: 'Test service',
    signUrl: 'https://studio.example.test/sign', deadlineDate: '2027-01-10', isUrgent: false,
    primaryColor: '#2563eb', accentColor: '#dc2626',
  });

describe('the first contract email is not a reminder (#1319)', () => {
  it('has a first-send subject that names the item, in English and Hebrew', () => {
    for (const language of ['en', 'he'] as const) {
      const { subject } = contractLinkWords({ language, studio: 'Studio', item: 'Test service' });
      expect(subject).toContain('Test service');
      expect(subject).not.toMatch(REMINDER);
    }
  });

  it('uses the standard Edit words when the studio saved none, and its own words when it did', () => {
    expect(contractLinkWords({ language: 'en', studio: 'S', item: 'x' }).message).toBe('Please sign the contract using the link below.');
    expect(contractLinkWords({ language: 'he', studio: 'S', item: 'x' }).message).toBe('נא לחתום על החוזה בקישור למטה.');
    expect(contractLinkWords({ language: 'en', studio: 'S', item: 'x', ownMessage: '  Our words  ' }).message).toBe('Our words');
    expect(contractLinkWords({ language: 'en', studio: 'S', item: 'x', ownMessage: '   ' }).message).toBe('Please sign the contract using the link below.');
  });

  it('replaces the reminder opening in the email, keeping the item and the sign link', () => {
    for (const language of ['en', 'he'] as const) {
      const { message } = contractLinkWords({ language, studio: 'Studio', item: 'Test service' });
      const html = applyOwnWordsToShell(shell(language).html, { message, locked: 'Test service' });
      expect(html).toContain(message);
      expect(html).toContain('Test service');
      expect(html).toContain('https://studio.example.test/sign');
      expect(html).not.toContain('A quick reminder about the contract');
      expect(html).not.toContain('תזכורת קטנה');
    }
  });

  it('send-job-contract-link sends the first-send subject and words, every time', () => {
    const src = readFileSync(resolve(root, 'supabase/functions/send-job-contract-link/index.ts'), 'utf8');
    expect(src).toMatch(/subject: firstWords\.subject/);
    expect(src).toMatch(/ownMessage: firstWords\.message/);
    expect(src).not.toMatch(/ownMessage: own\.message,/);
  });
});
