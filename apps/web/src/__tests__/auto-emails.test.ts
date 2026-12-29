import { describe, expect, it } from 'vitest';
import {
  AUTO_EMAIL_STARTERS,
  autoEmailEventsFor,
  autoEmailKey,
  autoEmailSendDays,
  autoEmailStarter,
  autoEmailStartersFor,
  autoEmailWordsReady,
  autoEmailBirthdayForPupils,
  anniversaryBookingDays,
  readyMadeAutoEmailsFor,
  autoEmailGiftCode,
  parseAutoEmailGift,
  birthdayIn,
  buildAutoEmail,
  emptyAutoEmailWords,
  eventDayFor,
  isAutoEmailRestDay,
  parseAutoEmailRule,
  parseAutoEmailWords,
} from '@shared/index';
import en from '@/i18n/en.json';
import he from '@/i18n/he.json';

const classes = { classes: true, projects: false, appointments: false };
const projects = { classes: false, projects: true, appointments: false };

describe('own automatic emails: when they go', () => {
  it('works out the event day from the send day', () => {
    expect(eventDayFor('2027-01-04', 'after', 1)).toBe('2027-01-03');
    expect(eventDayFor('2027-01-04', 'before', 2)).toBe('2027-01-06');
    expect(eventDayFor('2027-01-04', 'on', 0)).toBe('2027-01-04');
    expect(eventDayFor('2027-03-01', 'after', 30)).toBe('2027-01-30');
  });

  it('sends nothing on Shabbat and catches up the next working day', () => {
    // 2 Jan 2027 is a Saturday.
    expect(isAutoEmailRestDay('2027-01-02')).toBe(true);
    expect(autoEmailSendDays('2027-01-02')).toEqual([]);
    expect(autoEmailSendDays('2027-01-03')).toEqual(['2027-01-03', '2027-01-02']);
    expect(autoEmailSendDays('2027-01-04')).toEqual(['2027-01-04']);
  });

  it('keeps a 29 February birthday on the 28th in other years', () => {
    expect(birthdayIn('2016-02-29', 2027)).toBe('2027-02-28');
    expect(birthdayIn('2016-02-29', 2028)).toBe('2028-02-29');
    expect(birthdayIn('2019-07-14', 2027)).toBe('2027-07-14');
    expect(birthdayIn('not a date', 2027)).toBeNull();
  });

  it('claims each email once per rule, person and event day', () => {
    expect(autoEmailKey('r1', 'p1', '2027-01-03')).toBe('auto:r1:p1:2027-01-03');
  });
});

describe('own automatic emails: what a studio can pick', () => {
  it('shows only what the studio does', () => {
    expect(autoEmailEventsFor(classes)).toEqual(['enrolled', 'first_class', 'trial_class', 'birthday', 'last_visit']);
    // Birthday emails for every studio (owner, 29 Dec 2026).
    expect(autoEmailEventsFor(projects)).toEqual(['birthday', 'last_visit', 'booking', 'first_booking', 'anniversary']);
  });

  it('fills in every starting point, with the studio name in the subject', () => {
    const starters = autoEmailStartersFor('Bella Dance', classes);
    expect(starters.map((s) => s.id)).toEqual(AUTO_EMAIL_STARTERS.filter((id) => id !== 'first_booking' && id !== 'anniversary'));
    const welcome = starters[0];
    expect(welcome).toMatchObject({ event: 'enrolled', direction: 'after', days: 1, kind: 'service' });
    expect(welcome.words.subject).toEqual({ en: 'Welcome to Bella Dance!', he: 'ברוכים הבאים לBella Dance!' });
    for (const s of starters.filter((x) => x.id !== 'blank')) expect(autoEmailWordsReady(s.words)).toBe(true);
    expect(autoEmailStarter('birthday', 'X', classes)?.kind).toBe('marketing');
  });

  it('leaves out class starting points for a projects studio', () => {
    const ids = autoEmailStartersFor('Lens', projects).map((s) => s.id);
    expect(ids).toEqual(['birthday', 'miss_you', 'first_booking', 'anniversary', 'blank']);
    expect(autoEmailStarter('blank', 'Lens', projects)?.event).toBe('birthday');
  });

  it('sends birthday emails to pupils in a class studio and to every client anywhere else', () => {
    expect(autoEmailBirthdayForPupils(true)).toBe(true);
    expect(autoEmailBirthdayForPupils(false)).toBe(false);
    expect(autoEmailBirthdayForPupils(null)).toBe(true);
    expect(autoEmailStarter('birthday', 'Lens', projects)).toMatchObject({ event: 'birthday', direction: 'on', kind: 'marketing' });
  });

  it('has the words for every starting point and event in English and Hebrew', () => {
    type Words = { auto_emails: { starter: Record<string, string>; event: Record<string, string> }; whats_new: { items: Record<string, { title: string }> } };
    for (const lang of [en, he] as unknown as Words[]) {
      for (const id of AUTO_EMAIL_STARTERS) expect(lang.auto_emails.starter[id]).toBeTruthy();
      for (const k of ['first_booking_a', 'first_booking_p', 'first_booking_ap', 'anniversary_a', 'anniversary_p', 'anniversary_ap']) {
        expect(lang.auto_emails.event[k]).toBeTruthy();
      }
      for (const k of ['enrolled', 'first_class', 'trial_class', 'birthday', 'birthday_general', 'booking_a', 'booking_p', 'booking_ap', 'last_visit_cap']) {
        expect(lang.auto_emails.event[k]).toBeTruthy();
      }
      expect(lang.whats_new.items.own_auto_emails.title).toBeTruthy();
    }
  });
});

describe('own automatic emails: saved rows', () => {
  it('reads a saved row and refuses a broken one', () => {
    const rule = parseAutoEmailRule({
      id: 'r1',
      name: ' Welcome ',
      event: 'enrolled',
      direction: 'on',
      days: 4,
      offering_id: null,
      kind: 'service',
      words: { subject: { en: 'Hi\nthere', he: '' }, message: { en: 'Text', he: 'טקסט' } },
      enabled: true,
    });
    expect(rule).toMatchObject({ name: 'Welcome', days: 0, enabled: true });
    expect(rule?.words.subject.en).toBe('Hi there');
    expect(rule?.words.signoff).toEqual({ en: '', he: '' });
    expect(parseAutoEmailRule({ id: 'r', event: 'nope', direction: 'after', days: 1, kind: 'service' })).toBeNull();
    expect(parseAutoEmailRule({ id: 'r', event: 'enrolled', direction: 'after', days: 400, kind: 'service' })).toBeNull();
  });

  it('needs a subject and a message to send', () => {
    expect(autoEmailWordsReady(emptyAutoEmailWords())).toBe(false);
    expect(autoEmailWordsReady(parseAutoEmailWords({ subject: { he: 'שלום' }, message: { he: 'טקסט' } }))).toBe(true);
  });
});

describe('own automatic emails: the email', () => {
  const words = parseAutoEmailWords({
    subject: { en: 'Welcome', he: 'ברוכים הבאים' },
    message: { en: 'Glad you <joined>.', he: 'שמחים שהצטרפתם.' },
    signoff: { en: 'See you!', he: '' },
  });

  it('is English then Hebrew, with the locked parts around the studio words', () => {
    const built = buildAutoEmail({
      studio: 'Bella Dance',
      recipientName: 'Dana Cohen',
      words,
      forNames: ['Noa'],
      about: { en: 'Ballet 4-6 · Sunday', he: 'בלט 4-6 · יום ראשון' },
    });
    expect(built.subject).toBe('Welcome | ברוכים הבאים');
    expect(built.text).toContain('Hello Dana,');
    expect(built.text).toContain('שלום Dana,');
    expect(built.text).toContain('For: Noa');
    expect(built.text).toContain('עבור: Noa');
    expect(built.text).toContain('Ballet 4-6 · Sunday');
    // An empty Hebrew sign-off uses the English one.
    expect(built.text.split('* * *')[1]).toContain('See you!');
    expect(built.html).toContain('Glad you &lt;joined&gt;.');
    expect(built.html).not.toContain('<joined>');
    expect(built.text).not.toContain('Unsubscribe');
  });

  it('marks news and offers as an advertisement, with the unsubscribe footer', () => {
    const built = buildAutoEmail({
      studio: 'Bella Dance',
      words,
      marketing: { details: 'Bella Dance, 1 Main St', unsubscribeUrl: 'https://bella.example/unsubscribe/abc' },
    });
    expect(built.subject.startsWith('פרסומת: ')).toBe(true);
    expect(built.text).toContain('Unsubscribe: https://bella.example/unsubscribe/abc');
    expect(built.text).toContain('להסרה מרשימת התפוצה: https://bella.example/unsubscribe/abc');
    expect(built.html).toContain('href="https://bella.example/unsubscribe/abc"');
  });

  it('says a test is a test', () => {
    expect(buildAutoEmail({ studio: 'S', words, test: true }).subject.startsWith('[Test / ניסיון]')).toBe(true);
  });
});

describe('ready-made thank-you and one-year emails (owner, 29 Dec 2026)', () => {
  it('waits, ready-made, in every appointments or projects studio until it is saved', () => {
    expect(readyMadeAutoEmailsFor('Lens', projects, []).map((s) => s.id)).toEqual(['first_booking', 'anniversary']);
    expect(readyMadeAutoEmailsFor('Lens', projects, [{ starter: 'anniversary' }]).map((s) => s.id)).toEqual(['first_booking']);
    expect(readyMadeAutoEmailsFor('Bella', classes, [])).toEqual([]);
    const [welcome, year] = readyMadeAutoEmailsFor('Lens', projects, []);
    expect(welcome).toMatchObject({ event: 'first_booking', direction: 'after', days: 1, kind: 'service' });
    expect(year).toMatchObject({ event: 'anniversary', direction: 'on', days: 0, kind: 'marketing' });
    expect(autoEmailWordsReady(welcome.words) && autoEmailWordsReady(year.words)).toBe(true);
    expect(welcome.words.subject.en).toContain('Lens');
  });

  it('finds the day a year before, with 29 February on the 28th', () => {
    expect(anniversaryBookingDays('2027-06-14')).toEqual(['2026-06-14']);
    expect(anniversaryBookingDays('2029-02-28')).toEqual(['2028-02-28', '2028-02-29']);
    expect(anniversaryBookingDays('2028-02-28')).toEqual(['2027-02-28']);
    expect(anniversaryBookingDays('nope')).toEqual([]);
  });

  it('keeps which ready-made email a saved row came from', () => {
    const row = { id: 'r', event: 'anniversary', direction: 'on', days: 0, kind: 'marketing', words: {}, starter: 'anniversary' };
    expect(parseAutoEmailRule(row)?.starter).toBe('anniversary');
    expect(parseAutoEmailRule({ ...row, starter: 'other' })?.starter).toBeNull();
  });
});

describe('a gift in news-and-offers emails (owner, 29 Dec 2026)', () => {
  const words = { subject: { en: 'Happy birthday', he: 'יום הולדת שמח' }, message: { en: 'Hi', he: 'היי' }, signoff: { en: '', he: '' } };
  const marketing = { details: 'Lens', unsubscribeUrl: 'https://lens.example/unsubscribe/x' };

  it('reads a saved gift and refuses a broken one', () => {
    expect(parseAutoEmailGift({ type: 'discount', unit: 'percent', value: 15, days: 30 })).toEqual({ type: 'discount', unit: 'percent', value: 15, days: 30 });
    expect(parseAutoEmailGift({ type: 'discount', unit: 'percent', value: 95, days: 30 })).toBeNull();
    expect(parseAutoEmailGift({ type: 'offer', text: '  A free mini session ', days: 14 })).toEqual({ type: 'offer', text: 'A free mini session', days: 14 });
    expect(parseAutoEmailGift({ type: 'offer', text: '', days: 14 })).toBeNull();
    expect(parseAutoEmailGift({ type: 'discount', unit: 'amount', value: 5000, days: 0 })).toBeNull();
    // A gift is kept only on news and offers.
    const row = { id: 'r', event: 'birthday', direction: 'on', days: 0, words: {}, gift: { type: 'offer', text: 'Cake', days: 7 } };
    expect(parseAutoEmailRule({ ...row, kind: 'marketing' })?.gift).toEqual({ type: 'offer', text: 'Cake', days: 7 });
    expect(parseAutoEmailRule({ ...row, kind: 'service' })?.gift).toBeNull();
  });

  it('makes codes that read clearly', () => {
    let i = 0;
    const code = autoEmailGiftCode(() => (i++ % 10) / 10);
    expect(code).toMatch(/^GIFT-[A-HJKMNP-Z2-9]{6}$/);
  });

  it('shows the gift box with the code and the last day, in both languages', () => {
    const built = buildAutoEmail({
      studio: 'Lens',
      words,
      marketing,
      gift: { gift: { type: 'discount', unit: 'percent', value: 15, days: 30 }, code: 'GIFT-7K2Q9M', lastDay: '2027-02-28', birthday: true, url: 'https://lens.example' },
    });
    expect(built.text).toContain('Your birthday gift');
    expect(built.text).toContain('מתנת יום ההולדת שלך');
    expect(built.text).toContain('GIFT-7K2Q9M');
    expect(built.text).toContain('15%');
    expect(built.html).toContain('https://lens.example');
    // Never in a service email.
    expect(buildAutoEmail({ studio: 'Lens', words, gift: { gift: { type: 'offer', text: 'Cake', days: 7 }, code: null, lastDay: '2027-02-28' } }).text).not.toContain('Cake');
  });
});
