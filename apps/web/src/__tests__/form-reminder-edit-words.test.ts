/**
 * Edit words for the automatic form reminders (owner, 23 Dec 2026). The studio's message replaces
 * our intro; the class, the deadline, the button and the "Already signed?" line stay locked.
 */
import { describe, expect, it } from 'vitest';
import { EMAIL_TEXT_KEYS, standardEmailWords } from '@shared/index';
import { ownWordsVariables } from '../../../../supabase/functions/_shared/own-email-words.ts';
import { renderWaiverReminderHtml } from '../../../../supabase/functions/_shared/render-waiver-reminder-email.ts';
import { applyOwnWordsToShell } from '../../../../supabase/functions/_shared/own-email-words.ts';

const words = (message: string, signoff = '') => ({ message: { en: message, he: message }, signoff: { en: signoff, he: signoff } });
const input = {
  language: 'en' as const, schoolName: 'Studio', recipientName: 'Dana', className: 'Ballet',
  signUrl: 'https://studio.example.test/sign', deadlineDate: '2027-01-10', isUrgent: false,
  primaryColor: '#2563eb', accentColor: '#dc2626',
};

describe('form reminder words', () => {
  it('has a key and polite standard words in both languages', () => {
    expect(EMAIL_TEXT_KEYS).toContain('form_reminder');
    const standard = standardEmailWords('form_reminder', 'Studio');
    expect(standard.message.en).toContain('form');
    expect(standard.message.he.trim()).not.toBe('');
  });

  it('adds nothing when the studio saved nothing', () => {
    expect(ownWordsVariables({}, 'form_reminder', 'en')).toEqual({});
    expect(ownWordsVariables({ form_reminder: words('Hi!', 'Miss R') }, 'form_reminder', 'en')).toEqual({ ownMessage: 'Hi!', ownSignoff: 'Miss R' });
  });

  it('keeps the class, the deadline, the button and the "Already signed?" line', () => {
    for (const isUrgent of [false, true]) {
      const { html } = renderWaiverReminderHtml({ ...input, isUrgent });
      const own = applyOwnWordsToShell(html, { message: 'Please pop in your form when you can!', signoff: 'Miss R', locked: 'Ballet' });
      expect(own).toContain('Please pop in your form when you can!');
      expect(own).toContain('Miss R');
      expect(own).toContain('Ballet');
      expect(own).toContain('https://studio.example.test/sign');
      expect(own).toContain('Already signed?');
      expect(own).not.toContain('A quick reminder about the form');
    }
  });
});
