/**
 * Automatic enrol reminders (tenants.class_reminders.enrol, run-class-reminders):
 * who is still open, from which day, which days a reminder goes, the cap, and
 * the email's next-class line and stop link.
 * Run: pnpm -C apps/web test enrol-reminders-auto
 */
import { describe, expect, it } from 'vitest';
import {
  enrolReminderToday,
  enrolRemindersOn,
  isOpenLead,
  startDay,
} from '../../../../supabase/functions/_shared/enrol-reminders.ts';
import type { ReminderOffering } from '../../../../supabase/functions/_shared/class-reminders.ts';
import { enrolReminderEmail } from '@shared/index';

// 2026-12-16 is a Wednesday.
const wednesday: ReminderOffering = {
  id: 'o1',
  name: 'Grade 2 ballet',
  day_of_week: 3,
  start_time: '16:30:00',
  end_time: '17:15:00',
  location: null,
  season_start: '2026-09-01',
  season_end: '2027-06-30',
};
const never = () => false;
const base = { trialAhead: false, sentBefore: 0, sessions: [], isOff: never };

describe('enrolRemindersOn / isOpenLead', () => {
  it('is on unless the studio switched it off', () => {
    expect(enrolRemindersOn({})).toBe(true);
    expect(enrolRemindersOn(null)).toBe(true);
    expect(enrolRemindersOn({ enrol: true })).toBe(true);
    expect(enrolRemindersOn({ enrol: false })).toBe(false);
  });

  it('skips won, lost, linked or email-less leads', () => {
    const lead = { id: 'l', stage: 'trial_done', email: 'a@b.test', converted_engagement_id: null };
    expect(isOpenLead(lead)).toBe(true);
    expect(isOpenLead({ ...lead, stage: 'won' })).toBe(false);
    expect(isOpenLead({ ...lead, stage: 'lost' })).toBe(false);
    expect(isOpenLead({ ...lead, converted_engagement_id: 'e' })).toBe(false);
    expect(isOpenLead({ ...lead, email: ' ' })).toBe(false);
  });
});

describe('startDay', () => {
  it('counts from the later of the enquiry and the last trial', () => {
    expect(startDay('2026-12-01', [])).toBe('2026-12-01');
    expect(startDay('2026-12-01', ['2026-12-09', null, '2026-12-02'])).toBe('2026-12-09');
  });
});

describe('enrolReminderToday with a known weekly class', () => {
  it('sends 3 days before and the day before the class', () => {
    const start = '2026-12-05';
    expect(enrolReminderToday({ ...base, today: '2026-12-13', start, offering: wednesday })).toEqual({
      send: true,
      classDate: '2026-12-16',
    });
    expect(enrolReminderToday({ ...base, today: '2026-12-15', start, offering: wednesday })).toEqual({
      send: true,
      classDate: '2026-12-16',
    });
    expect(enrolReminderToday({ ...base, today: '2026-12-14', start, offering: wednesday }).send).toBe(false);
    expect(enrolReminderToday({ ...base, today: '2026-12-16', start, offering: wednesday }).send).toBe(false);
  });

  it('skips a class day that is off', () => {
    const isOff = (d: string) => d === '2026-12-16';
    expect(enrolReminderToday({ ...base, isOff, today: '2026-12-13', start: '2026-12-05', offering: wednesday }).send).toBe(
      false,
    );
  });

  it('waits until the day after the enquiry or trial, and for a trial still ahead', () => {
    expect(enrolReminderToday({ ...base, today: '2026-12-13', start: '2026-12-13', offering: wednesday })).toEqual({
      send: false,
      reason: 'too_soon',
    });
    expect(
      enrolReminderToday({ ...base, trialAhead: true, today: '2026-12-13', start: '2026-12-01', offering: wednesday }),
    ).toEqual({ send: false, reason: 'trial_ahead' });
  });

  it('reaches an enquiry from 6 weeks ago the day before the first class of the season', () => {
    // Enquiry on 2 Nov, trial day 2 Dec, first class Wednesday 16 Dec.
    expect(
      enrolReminderToday({ ...base, today: '2026-12-15', start: startDay('2026-11-02', ['2026-12-02']), offering: wednesday }),
    ).toEqual({ send: true, classDate: '2026-12-16' });
    expect(enrolReminderToday({ ...base, today: '2026-12-15', start: '2026-11-02', offering: wednesday })).toEqual({
      send: true,
      classDate: '2026-12-16',
    });
  });

  it('stops after 3 reminders or 60 days', () => {
    expect(
      enrolReminderToday({ ...base, sentBefore: 3, today: '2026-12-13', start: '2026-12-05', offering: wednesday }),
    ).toEqual({ send: false, reason: 'enough' });
    expect(enrolReminderToday({ ...base, today: '2026-12-13', start: '2026-10-13', offering: wednesday })).toEqual({
      send: false,
      reason: 'too_late',
    });
  });

  it('falls back to days after when the season has ended', () => {
    const ended = { ...wednesday, season_end: '2026-12-01' };
    expect(enrolReminderToday({ ...base, today: '2026-12-07', start: '2026-12-05', offering: ended })).toEqual({
      send: true,
      classDate: null,
    });
  });
});

describe('enrolReminderToday without a known class', () => {
  it('sends 2, 7 and 14 days after', () => {
    const start = '2026-12-01';
    const days = ['2026-12-03', '2026-12-08', '2026-12-15'];
    for (let d = 2; d <= 20; d += 1) {
      const today = `2026-12-${String(d).padStart(2, '0')}`;
      expect(enrolReminderToday({ ...base, today, start, offering: null }).send).toBe(days.includes(today));
    }
  });
});

describe('enrolReminderEmail for automatic reminders', () => {
  it('adds the next class and the stop link in both languages', () => {
    const email = enrolReminderEmail({
      studio: 'Bella',
      recipientName: 'Dana',
      url: 'https://bella.example/enrol?class=o1&term=s1',
      classNames: ['Grade 2 ballet'],
      nextClass: { en: 'Wednesday 16 December, 4:30', he: 'יום רביעי, 16 בדצמבר, 16:30' },
      stopUrl: 'https://bella.example/unsubscribe/abc.def',
    });
    expect(email.text).toContain('Next class: Wednesday 16 December, 4:30');
    expect(email.text).toContain('השיעור הבא: יום רביעי, 16 בדצמבר, 16:30');
    expect(email.text).toContain("Don't want reminders or news from us? Stop them here: https://bella.example/unsubscribe/abc.def");
    expect(email.html).toContain('href="https://bella.example/unsubscribe/abc.def"');
    expect(email.html.match(/unsubscribe\/abc\.def"/g)).toHaveLength(2);
  });

  it('the manual reminder is unchanged: no stop link, no next class', () => {
    const email = enrolReminderEmail({ studio: 'Bella', url: 'https://bella.example/enrol' });
    expect(email.text).not.toContain('Stop them here');
    expect(email.text).not.toContain('Next class');
  });
});

describe('enrol reminders name the child (owner, 16 Dec 2026)', () => {
  it('names her in the subject and the text, both languages', () => {
    const email = enrolReminderEmail({ studio: 'Bella', url: 'https://bella.example/enrol', childNames: ['Noa'] });
    expect(email.subject).toBe('Bella: reminder to enrol Noa | תזכורת לרשום את Noa לBella');
    expect(email.text).toContain('A friendly reminder to enrol Noa at Bella.');
    expect(email.text).not.toContain('For: Noa');
  });
  it('sisters: both names', () => {
    const email = enrolReminderEmail({ studio: 'Bella', url: 'https://bella.example/enrol', childNames: ['Noa', 'Tamar'] });
    expect(email.subject).toContain('reminder to enrol Noa and Tamar');
    expect(email.text).toContain('לרשום את Noa וTamar');
  });
  it("the studio's own words get a For line", () => {
    const email = enrolReminderEmail({
      studio: 'Bella', url: 'https://bella.example/enrol', childNames: ['Noa'], words: { message: { en: 'Places are filling up!', he: 'המקומות מתמלאים!' } },
    });
    expect(email.text).toContain('For: Noa');
    expect(email.text).toContain('עבור: Noa');
  });
});
