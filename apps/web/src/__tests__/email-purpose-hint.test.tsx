import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import en from '@/i18n/en.json';
import he from '@/i18n/he.json';
import i18n from '@/i18n/i18n';
import { EmailPurposeHint, type EmailPurpose } from '@/components/EmailPurposeHint';

const PURPOSES: EmailPurpose[] = ['booking', 'order', 'enrolment'];

// Owner, 23 Dec 2026: one grey line under the client's Email box saying what we send there.
// It only says what the email is for: no "no spam" or "no adverts" promise.
describe('EmailPurposeHint', () => {
  it('has words in English and Hebrew for every page, with no promise about other emails', () => {
    for (const p of PURPOSES) {
      const key = `email_${p}` as const;
      const words = [en.legal.notice[key], he.legal.notice[key]];
      for (const w of words) {
        expect(w).toBeTruthy();
        expect(w).not.toMatch(/spam|advert|ספאם|פרסומ/i);
      }
    }
  });

  it('shows the booking line', async () => {
    await i18n.changeLanguage('en');
    render(<EmailPurposeHint purpose="booking" />);
    expect(screen.getByTestId('email-purpose-hint')).toHaveTextContent(
      "We'll send your booking details, reminders and receipt here.",
    );
  });
});
