/**
 * Found in the sweep after the "Tax invoice" studio email bug (24 Dec 2026): two studio emails
 * were written only in English, whatever the studio's language. Permanent test: keep it.
 */
import { describe, expect, it } from 'vitest';
import { classEmailsNotSentText } from '../../../../supabase/functions/_shared/class-emails-not-sent';
import { studioCopyText } from '../../../../supabase/functions/_shared/trial-send';

const text = { subject: 'Trial class tomorrow', body: 'Hi, see you tomorrow: https://x.test/sign?t=secret' };

describe('studio alerts come in the studio language', () => {
  it('the "class emails not sent" alert, one and many, EN and HE', () => {
    expect(classEmailsNotSentText('en', 1).subject).toBe('NOT SENT: 1 automatic class email today');
    expect(classEmailsNotSentText('en', 3).subject).toBe('NOT SENT: 3 automatic class emails today');
    const he = classEmailsNotSentText('he', 3);
    expect(he.subject).toBe('לא נשלחו היום 3 מיילים אוטומטיים לשיעורים');
    expect(he.body).toMatch(/[\u0590-\u05FF]/);
    expect(classEmailsNotSentText('he', 2).subject).toBe('לא נשלחו היום שני מיילים אוטומטיים לשיעורים');
    expect(he.body).not.toMatch(/\b(NOT SENT|automatic)\b/);
  });

  it('the copy of a trial email, sent and not sent, in Hebrew, link hidden', () => {
    const link = 'https://x.test/sign?t=secret';
    const sent = studioCopyText({ email: 'parent@example.test', text, link, failure: null, language: 'he' });
    expect(sent.subject).toBe('העתק: Trial class tomorrow');
    expect(sent.body).toContain('נשלח אל parent@example.test');
    expect(sent.body).not.toContain('secret');
    const failed = studioCopyText({ email: 'parent@example.test', text, link: null, failure: 'mail down', language: 'he' });
    expect(failed.subject.startsWith('לא נשלח: ')).toBe(true);
    expect(failed.body).toContain('mail down');
  });
});
