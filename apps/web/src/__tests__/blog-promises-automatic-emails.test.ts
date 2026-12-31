/**
 * What the blog articles promise (owner, 23 Dec 2026): "most families have already paid" in
 * unpaid-place reminders, a reminder the day before an appointment booked online, and one nudge
 * on an unanswered quote. Rules: packages/shared/src/automaticNudges.ts.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  APPOINTMENT_REMINDER_KEY,
  MOST_PAID_LINE_KEY,
  mostHavePaid,
  QUOTE_NUDGE_KEY,
  standardEmailWords,
} from '@shared/index';
import { buildEnrolmentUnpaidEmailCopy } from '../../../../supabase/functions/_shared/collections/build-dunning-email-context.ts';
import { renderPhotographerEmail } from '../../../../supabase/functions/_shared/photographer-emails/render.ts';
import { sendAutomaticEmail } from '../../../../supabase/functions/_shared/photographer-emails/send.ts';
import { applyOwnWordsAfterGreeting } from '../../../../supabase/functions/_shared/own-email-words.ts';
import {
  appointmentReminderVariables,
  nudgeWords,
  quoteNudgeVariables,
} from '../../../../supabase/functions/_shared/automatic-nudges.ts';
import { AUTOMATIC_EMAIL_KEYS, REMINDER_EMAIL_KEYS } from '@/features/quotes/lib/quoteSchemas';
import { RELEASES } from '@shared/releases';

/** Notifications › History rows are checked in sent-email-history-1318.test.ts. */
const noHistory = () => ({ insert: () => Promise.resolve({ error: null }) });

const shell = { schoolName: 'Studio', primaryColor: '#2563eb', accentColor: '#dc2626' };

describe('mostHavePaid', () => {
  it('is true only with at least 5 people and more than half paid', () => {
    expect(mostHavePaid({ paid: 3, total: 5 })).toBe(true);
    expect(mostHavePaid({ paid: 10, total: 12 })).toBe(true);
    expect(mostHavePaid({ paid: 2, total: 4 })).toBe(false); // too few people
    expect(mostHavePaid({ paid: 4, total: 4 })).toBe(false);
    expect(mostHavePaid({ paid: 5, total: 10 })).toBe(false); // half is not most
    expect(mostHavePaid({ paid: 0, total: 0 })).toBe(false);
    expect(mostHavePaid({ paid: 9, total: 6 })).toBe(false); // impossible counts say nothing
  });
});

describe('unpaid place reminder with the "most have paid" line', () => {
  const base = {
    language: 'en' as const,
    className: 'Tuesday Ballet',
    studentName: 'Noa Levi',
    childName: 'Noa Levi',
    attemptCount: 1,
    dueDate: '1 January 2027',
  };

  it('adds the line after the reminder text when it is given', () => {
    const line = standardEmailWords('most_paid_line', 'Studio').message.en;
    const out = buildEnrolmentUnpaidEmailCopy({ ...base, mostPaid: line });
    expect(out.intro.endsWith(` ${line}`)).toBe(true);
    expect(out.intro).toContain("Noa's Tuesday Ballet");
  });

  it('leaves the reminder exactly as before without it', () => {
    const before = buildEnrolmentUnpaidEmailCopy(base).intro;
    expect(buildEnrolmentUnpaidEmailCopy({ ...base, mostPaid: null }).intro).toBe(before);
    expect(before).not.toMatch(/already paid\./);
  });
});

describe('standard words', () => {
  it('has polite words in both languages for each new email', () => {
    for (const key of [MOST_PAID_LINE_KEY, APPOINTMENT_REMINDER_KEY, QUOTE_NUDGE_KEY] as const) {
      const words = standardEmailWords(key, 'Studio');
      expect(words.message.en.length).toBeGreaterThan(10);
      expect(words.message.he).toMatch(/[\u0590-\u05FF]/);
    }
  });

  it("uses the studio's own words when it saved some, else ours", () => {
    const tenant = { name: 'Studio', email_texts: { quote_nudge: { message: { en: 'Just checking in!', he: '' } } } };
    expect(nudgeWords(tenant, QUOTE_NUDGE_KEY, 'en').message).toBe('Just checking in!');
    expect(nudgeWords(tenant, QUOTE_NUDGE_KEY, 'he').message).toBe(standardEmailWords('quote_nudge', 'Studio').message.he);
  });
});

describe('quote nudge email', () => {
  const row = {
    tenant_id: 't', quote_id: 'q', public_token: 'tok', recipient_email: 'dana@example.test', recipient_name: 'Dana',
    total_minor: 150000, currency: 'ILS', valid_until: '2027-01-31', shoot_date: '2027-03-14',
  };

  it('keeps the quote details and button, with the nudge words in place of the first paragraph', () => {
    const variables = quoteNudgeVariables(row, 'en', 'https://studio.example.test/quote/tok');
    const rendered = renderPhotographerEmail({ key: 'quote_sent', language: 'en', variables, ...shell });
    const words = nudgeWords({ name: 'Studio', email_texts: null }, QUOTE_NUDGE_KEY, 'en');
    const html = applyOwnWordsAfterGreeting(rendered.html, words);
    expect(html).toContain('We wanted to make sure our quote reached you.');
    expect(html).not.toContain('Thank you for getting in touch');
    expect(html).toContain('https://studio.example.test/quote/tok');
    expect(html).toContain('14 March 2027');
    expect(html).toContain('1,500');
  });

  it('is claimed under its own key, drawn with the quote shell and its own subject', async () => {
    const rpc = vi.fn().mockResolvedValue({ data: 'log-1', error: null });
    const send = vi.fn().mockResolvedValue({ id: 'msg-1' });
    const outcome = await sendAutomaticEmail(
      { rpc, from: noHistory },
      {
        tenant: { id: 't', name: 'Studio', language_default: 'en', primary_color: null, accent_color: null, subdomain: 'studio', contact_email: 'hello@example.test' } as never,
        key: 'quote_nudge',
        template: 'quote_sent',
        subject: 'About your quote from Studio',
        words: { message: 'Just checking in!', signoff: 'Warmly, the team' },
        quoteId: 'q',
        to: 'dana@example.test',
        language: 'en',
        variables: quoteNudgeVariables(row, 'en', 'https://studio.example.test/quote/tok'),
      },
      send,
    );
    expect(outcome).toBe('sent');
    expect(rpc).toHaveBeenCalledWith('claim_automatic_email', expect.objectContaining({ p_email_key: 'quote_nudge', p_quote_id: 'q' }));
    const sent = send.mock.calls[0][0] as { subject: string; html: string };
    expect(sent.subject).toBe('About your quote from Studio');
    expect(sent.html).toContain('Just checking in!');
    expect(sent.html).toContain('Warmly, the team');
  });

  it('is not sent when the studio switched it off (claim returns nothing)', async () => {
    const rpc = vi.fn().mockResolvedValue({ data: null, error: null });
    const send = vi.fn();
    const outcome = await sendAutomaticEmail(
      { rpc, from: noHistory },
      {
        tenant: { id: 't', name: 'Studio', language_default: 'en', primary_color: null, accent_color: null } as never,
        key: 'quote_nudge', template: 'quote_sent', quoteId: 'q', to: 'dana@example.test', variables: {},
      },
      send,
    );
    expect(outcome).toBe('skipped');
    expect(send).not.toHaveBeenCalled();
  });
});

describe('appointment reminder email', () => {
  const row = {
    tenant_id: 't', engagement_id: 'e', person_id: 'p', recipient_person_id: 'p', recipient_email: 'dana@example.test',
    recipient_name: 'Dana', starts_at: '2026-12-24T08:30:00Z', ends_at: '2026-12-24T09:30:00Z', location: 'Studio 2', offering_name: 'Facial',
  };

  it('shows the time and place, the reminder words and a Change or cancel button', () => {
    const variables = appointmentReminderVariables(row, 'en', {
      url: 'https://studio.example.test/sign-in?t=abc',
      body: 'Need to change or cancel? You can do it from your own page with this button.',
      cta: 'Change or cancel',
      before: 'Need to change something? Just reply to this email.',
    });
    const rendered = renderPhotographerEmail({ key: 'shoot_reminder', language: 'en', variables, ...shell });
    const html = applyOwnWordsAfterGreeting(rendered.html, nudgeWords({ name: 'Studio', email_texts: null }, APPOINTMENT_REMINDER_KEY, 'en'));
    expect(html).toContain('A quick reminder about your appointment tomorrow.');
    expect(html).not.toContain('in two days');
    expect(html).toContain('10:30');
    expect(html).toContain('Studio 2');
    expect(html).toContain('Change or cancel');
    expect(html).toContain('https://studio.example.test/sign-in?t=abc');
  });

  it('goes without the button when there is no sign-in link', () => {
    const variables = appointmentReminderVariables(row, 'he', null);
    const rendered = renderPhotographerEmail({ key: 'shoot_reminder', language: 'he', variables, ...shell });
    expect(rendered.html).not.toContain('sign-in');
  });
});

describe('every automatic email switch the app shows is allowed by the database', () => {
  it('appears in the latest tenant_automatic_emails CHECK', () => {
    const dir = join(__dirname, '../../../../supabase/migrations');
    const latest = readdirSync(dir)
      .filter((f) => f.endsWith('.sql'))
      .sort()
      .map((f) => readFileSync(join(dir, f), 'utf8'))
      .filter((sql) => sql.includes('ADD CONSTRAINT tenant_automatic_emails_email_key_check'))
      .pop() as string;
    const check = /ADD CONSTRAINT tenant_automatic_emails_email_key_check CHECK \(email_key IN\s*\(([^)]*)\)/.exec(latest)?.[1] ?? '';
    for (const key of [...AUTOMATIC_EMAIL_KEYS, ...REMINDER_EMAIL_KEYS]) expect(check).toContain(`'${key}'`);
  });

  it('each new email is on the release list', () => {
    for (const id of [MOST_PAID_LINE_KEY, APPOINTMENT_REMINDER_KEY, QUOTE_NUDGE_KEY]) {
      expect(RELEASES.some((r) => r.id === id)).toBe(true);
    }
  });
});
