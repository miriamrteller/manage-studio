/**
 * Free trial class emails (owner, 2 Dec 2026): who gets the trial-morning
 * email, which class, the sign link for anyone not signed yet, and every email
 * English first with a Hebrew note on top and the Hebrew below.
 * Run: pnpm -C apps/web test trial-emails
 */
import { describe, expect, it } from 'vitest';
import {
  bilingualEmail,
  hebrewNumeral,
  HEBREW_BELOW_NOTE,
  jewishDate,
} from '../../../../supabase/functions/_shared/bilingual-email.ts';
import {
  nextTrialDate,
  parseTrialConfig,
  pickedClassLabel,
  saidYesToTrial,
  trialAnswerKey,
  trialDayKey,
  trialEmail,
  trialOfferingId,
  type TrialEmailInput,
} from '../../../../supabase/functions/_shared/trial-reminders.ts';
import { trialSignEmailText } from '../../../../supabase/functions/_shared/lead-trial.ts';
import { studioCopyText } from '../../../../supabase/functions/_shared/trial-send.ts';
import { parseClassReminders, whereFor } from '../../../../supabase/functions/_shared/class-reminders.ts';
import { mergeClassReminders } from '@/features/notifications-admin/components/ClassRemindersSetting';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';

const config = parseTrialConfig({
  morning: true,
  trial: { dates: ['2026-12-02', 'bad'], class_question: 'c_cls', class_offerings: [A, 'nope', B] },
})!;

const base: TrialEmailInput = {
  parentName: 'Dana Levi',
  childName: 'Noa Levi',
  className: 'Kita 3-5',
  date: '2026-12-02',
  startTime: '17:15:00',
  endTime: '18:00:00',
  location: 'Abarbanel 23 top floor',
  wearEn: 'Tights and ballet shoes.',
  wearHe: 'גרביונים ונעלי בלט.',
  studio: 'Creative Ballet Academy',
  signLink: null,
  isToday: true,
};

describe('trial config', () => {
  it('keeps valid dates and maps answers to classes by option order', () => {
    expect(config.dates).toEqual(['2026-12-02']);
    expect(trialOfferingId(config, { c_cls: { value: '0' } })).toBe(A);
    expect(trialOfferingId(config, { c_cls: { value: '2' } })).toBe(B);
    expect(trialOfferingId(config, { c_cls: { value: '1' } })).toBeNull();
    expect(trialOfferingId(config, { c_cls: { value: '9' } })).toBeNull();
    expect(trialOfferingId(config, {})).toBeNull();
  });

  it('is off without a question or classes; no dates = each trial has its own day', () => {
    expect(parseTrialConfig({})).toBeNull();
    expect(parseTrialConfig({ trial: { dates: [], class_question: 'c_cls', class_offerings: [A] } })?.dates).toEqual([]);
    expect(parseTrialConfig({ trial: { dates: ['2026-12-02'], class_question: 'c_cls', class_offerings: [] } })).toBeNull();
  });

  it('finds the next trial date', () => {
    expect(nextTrialDate(config, '2026-12-01')).toBe('2026-12-02');
    expect(nextTrialDate(config, '2026-12-02')).toBe('2026-12-02');
    expect(nextTrialDate(config, '2026-12-03')).toBeNull();
  });

  it('reads the trial question and a Yes answer', () => {
    const key = trialAnswerKey({ custom: [{ id: 'cls' }, { id: 'trial', trial: true }] });
    expect(key).toBe('c_trial');
    expect(saidYesToTrial(key, { c_trial: { value: '0' } })).toBe(true);
    expect(saidYesToTrial(key, { c_trial: { value: '1' } })).toBe(false);
    expect(saidYesToTrial(null, { c_trial: { value: '0' } })).toBe(false);
    expect(trialDayKey('L', '2026-12-02')).toBe('trial-day:L:2026-12-02');
  });
});

describe('trial emails', () => {
  it('booked: see you today, with time, Jewish date, where and what to wear, English then Hebrew', () => {
    const { subject, body } = trialEmail(base, 'morning');
    expect(subject).toBe("See you today at Noa's trial class! | נתראה היום בשיעור הניסיון של Noa!");
    expect(body.startsWith(HEBREW_BELOW_NOTE)).toBe(true);
    expect(body).toContain("See you today at Noa's trial class (Kita 3-5)!");
    expect(body).toContain('When: today, Wednesday 2 December (22 Kislev), at 5:15–6:00');
    expect(body).toContain('Where: Abarbanel 23 top floor');
    expect(body).toContain('What to wear: Tights and ballet shoes.');
    expect(body).toContain('כ״ב בכסלו');
    expect(body).toContain('17:15–18:00');
    expect(body.indexOf('Hi Dana,')).toBeLessThan(body.indexOf('שלום Dana,'));
  });

  it('not signed: one quick step, with the sign link in both languages', () => {
    const link = 'https://studio.example/trial?t=abc';
    const { subject, body } = trialEmail({ ...base, signLink: link }, 'morning');
    expect(subject).toBe("Noa's trial class today: one quick step | שיעור ניסיון של Noa היום: צעד אחד קטן");
    expect(body.split(link)).toHaveLength(3);
    expect(body).toContain('sign our form, which books the place');
  });

  it('confirmation after signing, before the day', () => {
    const { subject, body } = trialEmail({ ...base, isToday: false }, 'booked');
    expect(subject).toBe("Noa's free trial class is booked | שיעור הניסיון החינמי של Noa שמור");
    expect(body).toContain("Noa's free trial class (Kita 3-5) is booked.");
    expect(body).toContain('When: Wednesday 2 December (22 Kislev), at 5:15–6:00');
  });

  it('the signing email is bilingual too', () => {
    const { subject, body } = trialSignEmailText('he', { name: 'Dana', studio: 'CB', link: 'https://x/t' });
    expect(subject.startsWith('Your free trial class at CB | ')).toBe(true);
    expect(body.startsWith(HEBREW_BELOW_NOTE)).toBe(true);
    expect(body.indexOf('Hello Dana')).toBeLessThan(body.indexOf('שלום Dana'));
  });
});

describe('bilingual helpers', () => {
  it('Hebrew numerals', () => {
    expect(hebrewNumeral(1)).toBe('א׳');
    expect(hebrewNumeral(15)).toBe('ט״ו');
    expect(hebrewNumeral(16)).toBe('ט״ז');
    expect(hebrewNumeral(22)).toBe('כ״ב');
    expect(hebrewNumeral(30)).toBe('ל׳');
  });

  it('Jewish dates', () => {
    expect(jewishDate('2026-12-16', 'en')).toBe('6 Tevet');
    expect(jewishDate('2026-12-02', 'he')).toBe('כ״ב בכסלו');
  });

  it('puts the Hebrew note first, then English, then Hebrew', () => {
    const out = bilingualEmail({ subject: 'Hi', body: 'Hello' }, { subject: 'שלום', body: 'שלום לך' });
    expect(out.subject).toBe('Hi | שלום');
    expect(out.body.split('\n')[0]).toBe(HEBREW_BELOW_NOTE);
    expect(out.body.indexOf('Hello')).toBeLessThan(out.body.indexOf('שלום לך'));
  });
});

describe('saving Automatic emails keeps the trial settings', () => {
  it('merges the page fields over the saved setting', () => {
    const next = { morning: false, no_class: true, enrol: false, enrol_text: { en: '', he: '' }, wear_en: 'a', wear_he: 'b', closed_dates: [] };
    expect(mergeClassReminders({ morning: true, trial: { dates: ['2026-12-02'] } }, next)).toEqual({
      ...next,
      trial: { dates: ['2026-12-02'] },
    });
    expect(mergeClassReminders(null, next)).toEqual(next);
  });
});

describe('studio copy and address', () => {
  it('copies each email to the studio, hiding the signing link', () => {
    const link = 'https://studio.example/trial?t=secret';
    const text = trialEmail({ ...base, signLink: link }, 'morning');
    const copy = studioCopyText({ email: 'parent@example.com', text, link, failure: null });
    expect(copy.subject).toBe(`Copy: ${text.subject}`);
    expect(copy.body).toContain('sent to parent@example.com');
    expect(copy.body).not.toContain('secret');
  });

  it('says NOT SENT when the email failed', () => {
    const text = trialEmail(base, 'morning');
    const copy = studioCopyText({ email: 'parent@example.com', text, link: null, failure: 'mail down' });
    expect(copy.subject.startsWith('NOT SENT: ')).toBe(true);
    expect(copy.body).toContain('mail down');
  });

  it('gives the address in English and in Hebrew', () => {
    const { body } = trialEmail({ ...base, location: 'Abarbanel 23, top floor, Rechavia', locationHe: 'אברבנאל 23, קומה עליונה, רחביה' }, 'booked');
    expect(body).toContain('Where: Abarbanel 23, top floor, Rechavia');
    expect(body).toContain('איפה: אברבנאל 23, קומה עליונה, רחביה');
  });

  it('class emails use the studio address per language, else the class location', () => {
    const cfg = parseClassReminders({ where_en: 'Abarbanel 23', where_he: 'אברבנאל 23' });
    expect(whereFor(cfg, 'en', 'Room 1')).toBe('Abarbanel 23');
    expect(whereFor(cfg, 'he', 'Room 1')).toBe('אברבנאל 23');
    expect(whereFor(parseClassReminders({}), 'he', 'Room 1')).toBe('Room 1');
  });
});

describe('the class as the parent picked it', () => {
  it('names the age group and time in each language', () => {
    const picked = pickedClassLabel(config, {
      c_cls: { value: '1', display: [{ en: 'Grades 3–5 · Wed 5:15–6:00', he: 'כיתות ג׳–ה׳ · רביעי 5:15–6:00' }] },
    });
    expect(picked).toEqual({ en: 'Grades 3–5 · Wed 5:15–6:00', he: 'כיתות ג׳–ה׳ · רביעי 5:15–6:00' });
    expect(pickedClassLabel(config, {})).toBeNull();
    const { body } = trialEmail({ ...base, className: picked!.en, classNameHe: picked!.he }, 'booked');
    expect(body).toContain('free trial class (Grades 3–5 · Wed 5:15–6:00) is booked');
    expect(body).toContain('(כיתות ג׳–ה׳ · רביעי 5:15–6:00) שמור');
  });
});
