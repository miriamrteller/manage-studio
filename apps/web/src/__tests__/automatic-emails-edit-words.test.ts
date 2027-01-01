/**
 * Edit words for the automatic emails (owner, 23 Dec 2026: "our defaults will be naturally polite
 * but they can write whatever they want"). The studio's words replace ours; the lines that say
 * what happens to a place or a payment, and the names, dates, amounts and buttons, stay locked.
 */
import { describe, expect, it, vi } from 'vitest';
import { EMAIL_TEXT_KEYS, standardEmailWords } from '@shared/index';
import { RELEASES } from '@shared/releases';
import {
  dunningLockedLine,
  ownDunningWords,
} from '../../../../supabase/functions/_shared/collections/build-dunning-email-context.ts';
import { buildClientPaymentProofReminderEmail } from '../../../../supabase/functions/_shared/pay-direct/email-copy.ts';
import {
  savedAutomaticWords,
  sendAutomaticEmail,
} from '../../../../supabase/functions/_shared/photographer-emails/send.ts';
import {
  familyMorningReminderEmail,
  familyNoClassEmail,
  hasClassAfter,
} from '../../../../supabase/functions/_shared/class-reminders.ts';
import { renderEnrolmentConfirmationHtml } from '../../../../supabase/functions/_shared/render-enrolment-confirmation-email.ts';
import { closingNote } from '../../../../supabase/functions/_shared/render-appointment-confirmation-email.ts';
import { enrolmentConfirmationWords } from '../../../../supabase/functions/_shared/build-enrolment-confirmation-payload.ts';
import { WORDED_AUTOMATIC_EMAIL_KEYS, WORDS_ONLY_EMAIL_KEYS } from '@/features/quotes/lib/quoteSchemas';
import en from '@/i18n/en.json';
import he from '@/i18n/he.json';

/** Notifications › History rows are checked in sent-email-history-1318.test.ts. */
const noHistory = () => ({ insert: () => Promise.resolve({ error: null }) });

const words = (message: string, signoff = '') => ({ message: { en: message, he: message }, signoff: { en: signoff, he: signoff } });

describe('every editable automatic email', () => {
  const keys = [...WORDS_ONLY_EMAIL_KEYS, ...WORDED_AUTOMATIC_EMAIL_KEYS];

  it('has a key, polite standard words in both languages, and is on the release list', () => {
    for (const key of keys) {
      expect(EMAIL_TEXT_KEYS).toContain(key);
      const standard = standardEmailWords(key, 'Studio');
      expect(standard.message.en.trim(), key).not.toBe('');
      expect(standard.message.he.trim(), key).not.toBe('');
    }
    expect(RELEASES.map((r) => r.id)).toContain('edit_automatic_emails');
  });

  it('has its labels and hints in EN and HE', () => {
    for (const [lang, file] of [['en', en as unknown], ['he', he as unknown]] as const) {
      const sr = (file as { pages: { notifications: { standard_reminders: Record<string, string> } } }).pages.notifications.standard_reminders;
      const et = (file as { email_texts: Record<string, string> }).email_texts;
      for (const key of WORDS_ONLY_EMAIL_KEYS) {
        expect(sr[key], `${lang} ${key}`).toBeTruthy();
        expect(sr[`${key}_hint`], `${lang} ${key}_hint`).toBeTruthy();
      }
      for (const key of WORDED_AUTOMATIC_EMAIL_KEYS) expect(et[`hint_${key}`], `${lang} hint_${key}`).toBeTruthy();
      expect(et.hint_locked_consequence).toBeTruthy();
      expect((file as { whats_new: { items: Record<string, unknown> } }).whats_new.items.edit_automatic_emails).toBeTruthy();
    }
  });
});

describe('unpaid place and card renewal reminders', () => {
  it('use the studio words but keep the line about the place locked', () => {
    const locked = dunningLockedLine('en', { kind: 'enrolment_unpaid', attempt: 2, offlineDays: null });
    expect(locked).toBeTruthy();
    const own = ownDunningWords({
      emailTexts: { unpaid_reminder: words('A friendly nudge from us.', 'Thanks, the team') },
      key: 'unpaid_reminder',
      language: 'en',
      locked,
      mostPaid: 'Most families in Ballet have already paid.',
    });
    expect(own?.ownMessage).toContain('A friendly nudge from us.');
    expect(own?.ownMessage).toContain(locked!);
    expect(own?.ownMessage).toContain('Most families in Ballet have already paid.');
    expect(own?.ownSignoff).toBe('Thanks, the team');
  });

  it('keep our wording when the studio saved nothing', () => {
    expect(ownDunningWords({ emailTexts: {}, key: 'card_renewal', language: 'en', locked: 'x' })).toBeNull();
  });

  it('name the retry date in every renewal step, in both languages', () => {
    for (const attempt of [1, 2, 3]) {
      for (const lang of ['en', 'he'] as const) {
        const line = dunningLockedLine(lang, { kind: 'renewal', attempt, date: '1 Jan' });
        expect(line, `${lang} ${attempt}`).toBeTruthy();
      }
    }
    expect(dunningLockedLine('en', { kind: 'renewal', attempt: 1, date: '1 Jan' })).toContain('1 Jan');
    expect(dunningLockedLine('en', { kind: 'enrolment_unpaid', attempt: 1 })).toBeNull();
  });
});

describe('payment screenshot reminder', () => {
  const base = { language: 'en' as const, studioName: 'Studio', what: 'Ballet', totalFormatted: '₪100', ways: '', payUrl: 'https://studio.example.test/pay' };

  it('replaces our opening and keeps what it is for, the link and the ending', () => {
    const ours = buildClientPaymentProofReminderEmail(base).body;
    const theirs = buildClientPaymentProofReminderEmail({ ...base, words: { message: 'Hi, just a reminder!', signoff: 'Love, Studio' } }).body;
    expect(theirs.startsWith('Hi, just a reminder!')).toBe(true);
    expect(theirs).toContain('Ballet, ₪100');
    expect(theirs).toContain('https://studio.example.test/pay');
    expect(theirs.trim().endsWith('Love, Studio')).toBe(true);
    expect(ours).not.toContain('Hi, just a reminder!');
  });
});

describe('project emails', () => {
  it('use saved words only for the emails a studio can edit', () => {
    const tenant = { email_texts: { shoot_reminder: words('See you soon!'), quote: words('Not this one') } };
    expect(savedAutomaticWords(tenant, 'shoot_reminder', 'en')?.message).toBe('See you soon!');
    expect(savedAutomaticWords(tenant, 'quote_sent', 'en')).toBeUndefined();
    expect(savedAutomaticWords({ email_texts: {} }, 'review_request', 'en')).toBeUndefined();
  });

  it('send the studio words in the automatic reminder', async () => {
    const rpc = vi.fn().mockResolvedValue({ data: 'log-1', error: null });
    const send = vi.fn().mockResolvedValue({ id: 'm1' });
    const outcome = await sendAutomaticEmail(
      { rpc, from: noHistory },
      {
        tenant: {
          id: 't', name: 'Studio', language_default: 'en', primary_color: null, accent_color: null,
          subdomain: 'studio', contact_email: 'hello@example.test',
          email_texts: { shoot_reminder: words('Looking forward to seeing you!', 'Warmly') },
        } as never,
        key: 'shoot_reminder',
        engagementId: 'e',
        to: 'client@example.test',
        language: 'en',
        variables: { recipientName: 'Client', shootDate: '24 Dec', shootTime: '10:00', location: 'Studio' },
      },
      send,
    );
    expect(outcome).toBe('sent');
    const html = (send.mock.calls[0][0] as { html: string }).html;
    expect(html).toContain('Looking forward to seeing you!');
    expect(html).toContain('Warmly');
  });
});

describe('class morning and no-class emails', () => {
  const classes = [{ studentName: 'Noa Levi', className: 'Ballet', startTime: '16:30:00', endTime: '17:15:00', location: 'Hall 1' }];
  const base = { lang: 'en' as const, parentName: 'Dana', date: '2026-12-30', classes, studio: 'Studio' };

  it('have keys and standard words that match what is sent today', () => {
    for (const key of ['class_morning', 'no_class'] as const) {
      expect(EMAIL_TEXT_KEYS).toContain(key);
      expect(standardEmailWords(key, 'Studio').message.he.trim()).not.toBe('');
    }
    expect(familyMorningReminderEmail({ ...base, wear: '' }).body).toContain(standardEmailWords('class_morning', 'Studio').message.en);
    expect(familyNoClassEmail(base).body).toContain(standardEmailWords('no_class', 'Studio').message.en);
  });

  it('use the studio words and keep the class, time, place and names locked', () => {
    const morning = familyMorningReminderEmail({ ...base, wear: 'Pink tights', words: { message: 'Can\'t wait!', signoff: 'Miss R' } }).body;
    expect(morning).toContain("Can't wait!");
    expect(morning).toContain('Miss R');
    expect(morning).not.toContain('See you soon!');
    for (const locked of ['Noa', 'Ballet', 'Hall 1', 'Pink tights', 'Studio']) expect(morning).toContain(locked);

    const none = familyNoClassEmail({ ...base, words: { message: 'Enjoy the break!', signoff: '' } }).body;
    expect(none).toContain('Enjoy the break!');
    expect(none).toContain('Noa');
    expect(none).toContain('Ballet');
  });
});

describe('no-class notice when it is the season\'s last class', () => {
  const offering = {
    id: 'o', name: 'Ballet', day_of_week: 3, start_time: '16:30:00', end_time: '17:15:00',
    location: null, season_start: '2026-09-01', season_end: '2027-06-30',
  };
  const never = () => false;

  it('knows whether the class meets again after the day off', () => {
    expect(hasClassAfter(offering, '2027-06-23', [], never)).toBe(true); // 30 June is still a Wednesday in season
    expect(hasClassAfter(offering, '2027-06-30', [], never)).toBe(false); // the last Wednesday
    expect(hasClassAfter(offering, '2027-06-23', [], (d) => d === '2027-06-30')).toBe(false); // the last one is off too
    expect(hasClassAfter(offering, '2027-06-30', [{ offering_id: 'o', session_date: '2027-07-02', start_time: '10:00:00', end_time: '11:00:00' }], never)).toBe(true);
    expect(hasClassAfter({ ...offering, season_end: null }, '2027-06-30', [], never)).toBe(true);
  });

  it('does not say "see you at the next class" when there is none', () => {
    const base = {
      lang: 'en' as const, parentName: 'Dana', date: '2027-06-30', studio: 'Studio',
      classes: [{ studentName: 'Noa', className: 'Ballet', startTime: '16:30:00', endTime: null, location: null }],
    };
    const last = familyNoClassEmail({ ...base, noNextClass: true }).body;
    expect(last).not.toContain('next class');
    expect(last).toContain('Thank you, and enjoy the break!');
    expect(familyNoClassEmail({ ...base, lang: 'he', noNextClass: true }).body).toContain('תודה, ותיהנו מהחופשה!');
    expect(familyNoClassEmail(base).body).toContain('See you at the next class!');
  });
});

describe('enrolment and appointment confirmations', () => {
  const input = {
    language: 'en' as const, schoolName: 'Studio', recipientName: 'Dana', studentName: 'Noa', showStudentRow: true,
    className: 'Ballet', paymentSummary: { amountFormatted: '₪100', paidOnFormatted: '1 Jan', paymentMethodLabel: 'Cash' },
    pendingWaiver: false, primaryColor: '#2563eb', accentColor: '#dc2626',
  };

  it('standard words are the closing note sent today', () => {
    expect(renderEnrolmentConfirmationHtml(input)).toContain(standardEmailWords('enrolment_confirmation', 'Studio').message.en);
  });

  it('put the studio words in place of the note and keep the details', () => {
    const html = renderEnrolmentConfirmationHtml({ ...input, words: { message: 'So glad Noa is joining us!', signoff: 'Miss R' } });
    expect(html).toContain('So glad Noa is joining us!');
    expect(html).toContain('Miss R');
    expect(html).not.toContain('Please contact us if you have any questions.');
    expect(html).toContain('Ballet');
    expect(html).toContain('₪100');
  });

  it('sends nothing extra when the studio saved nothing', () => {
    expect(enrolmentConfirmationWords({}, 'en')).toEqual({});
    expect(enrolmentConfirmationWords({ enrolment_confirmation: words('Hi!') }, 'en')).toEqual({ ownMessage: 'Hi!' });
    expect(closingNote('Please contact us.', undefined)).toBe('Please contact us.');
    expect(closingNote('Please contact us.', { message: 'Any questions, just reply!', signoff: 'Dana' })).toBe('Any questions, just reply!\n\nDana');
  });
});
