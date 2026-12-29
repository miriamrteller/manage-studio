import { describe, expect, it } from 'vitest';
import { EMAIL_TEXT_KEYS, emailTextTestEmail } from '@shared/index';
import copyEn from '@shared/i18n/copy-en.json';
import copyHe from '@shared/i18n/copy-he.json';

/** "Send a test email to me" on every email (owner, 29 Dec 2026). */
describe('emailTextTestEmail', () => {
  const base = { studio: 'Lens Studio', recipientName: 'Sam', exampleUrl: 'https://lens.example.com', colour: '#112233' };

  it('names every editable email in both languages', () => {
    for (const key of EMAIL_TEXT_KEYS) {
      expect((copyEn as { email_test: { name: Record<string, string> } }).email_test.name[key], key).toBeTruthy();
      expect((copyHe as { email_test: { name: Record<string, string> } }).email_test.name[key], key).toBeTruthy();
    }
  });

  it('starts the subject with [Test] and says plainly it is a test that went only to them', () => {
    const en = emailTextTestEmail({ ...base, key: 'payment_link', lang: 'en', words: null });
    expect(en.subject.startsWith('[Test] ')).toBe(true);
    expect(en.subject).toContain('Lens Studio');
    expect(en.text).toContain('It went only to you');
    const he = emailTextTestEmail({ ...base, key: 'payment_link', lang: 'he', words: null });
    expect(he.subject.startsWith('[ניסיון] ')).toBe(true);
    expect(he.html).toContain('dir="rtl"');
  });

  it('uses the words as typed, and ours when the message is left as standard', () => {
    const own = emailTextTestEmail({
      ...base,
      key: 'form_link',
      lang: 'en',
      words: { message: { en: 'My own words', he: '' }, signoff: { en: 'See you soon', he: '' } },
    });
    expect(own.text).toContain('My own words');
    expect(own.text).toContain('See you soon');
    const standard = emailTextTestEmail({ ...base, key: 'form_link', lang: 'en', words: { message: { en: '', he: '' } } });
    expect(standard.text).not.toContain('My own words');
    expect(standard.text.length).toBeGreaterThan(50);
  });

  it("shows an example link and button that open the studio's page", () => {
    const built = emailTextTestEmail({ ...base, key: 'booking_link', lang: 'en', words: null });
    expect(built.html).toContain('href="https://lens.example.com"');
    expect(built.text).toContain('Example link: https://lens.example.com');
  });

  it('escapes what the studio typed', () => {
    const built = emailTextTestEmail({ ...base, key: 'quote', lang: 'en', words: { message: { en: '<b>hi</b>', he: '' } } });
    expect(built.html).not.toContain('<b>hi</b>');
  });
});
