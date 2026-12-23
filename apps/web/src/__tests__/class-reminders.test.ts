/**
 * Automatic class emails (tenants.class_reminders, run-class-reminders):
 * which days are class days, which are off (holidays + the studio's closed
 * dates), explicit sessions always count, and the email wording.
 * Run: pnpm -C apps/web test class-reminders
 */
import { describe, expect, it } from 'vitest';
import {
  addDays,
  classOnDate,
  formatClassTime,
  familyMorningReminderEmail,
  familyNoClassEmail,
  joinNames,
  morningReminderEmail,
  noClassEmail,
  parseClassReminders,
  weekdayOf,
  type ReminderOffering,
} from '../../../../supabase/functions/_shared/class-reminders.ts';
import { parseClassRemindersSetting } from '@/features/notifications-admin/components/ClassRemindersSetting';

const wednesday: ReminderOffering = {
  id: 'o-1',
  name: 'Grades 1–2',
  day_of_week: 3,
  start_time: '16:30:00',
  end_time: '17:15:00',
  location: 'Abarbanel 23, top floor',
  season_start: '2026-12-16',
  season_end: '2027-04-14',
};
const off = (dates: string[]) => (d: string) => dates.includes(d);

describe('parseClassReminders', () => {
  it('off by default; keeps valid closed dates only, sorted and unique', () => {
    expect(parseClassReminders(null)).toEqual({ morning: false, no_class: false, wear_en: '', wear_he: '', closed_dates: [], where_en: '', where_he: '' });
    expect(parseClassReminders({ morning: true, closed_dates: ['2027-03-24', 'nope', '2027-01-06', '2027-03-24'] })).toMatchObject({
      morning: true,
      closed_dates: ['2027-01-06', '2027-03-24'],
    });
  });
  it('the settings card reads the same shape', () => {
    expect(parseClassRemindersSetting({ no_class: true, closed_dates: ['2027-03-24', 'x'] })).toEqual({
      morning: false,
      no_class: true,
      enrol: true,
      wear_en: '',
      wear_he: '',
      closed_dates: ['2027-03-24'],
    });
  });
});

describe('classOnDate', () => {
  it('a Wednesday in the season is a class day', () => {
    expect(weekdayOf('2026-12-16')).toBe(3);
    expect(classOnDate(wednesday, '2026-12-16', [], off([]))).toEqual({
      occurrence: { offering: wednesday, start_time: '16:30:00', end_time: '17:15:00' },
      off: false,
    });
  });
  it('other weekdays and dates outside the season are not', () => {
    expect(classOnDate(wednesday, '2026-12-17', [], off([]))).toBeNull();
    expect(classOnDate(wednesday, '2026-12-09', [], off([]))).toBeNull();
    expect(classOnDate(wednesday, '2027-04-21', [], off([]))).toBeNull();
  });
  it('a closed date or holiday is a class day that is off', () => {
    expect(classOnDate(wednesday, '2027-03-24', [], off(['2027-03-24']))?.off).toBe(true);
  });
  it('an explicit session always counts, at its own time', () => {
    const session = { offering_id: 'o-1', session_date: '2027-03-24', start_time: '10:00:00', end_time: '11:00:00' };
    expect(classOnDate(wednesday, '2027-03-24', [session], off(['2027-03-24']))).toMatchObject({
      occurrence: { start_time: '10:00:00' },
      off: false,
    });
  });
  it('notice date: 6 days ahead, the day after the previous weekly class', () => {
    expect(addDays('2027-03-18', 6)).toBe('2027-03-24');
    expect(addDays('2026-12-31', 6)).toBe('2027-01-06');
  });
  it('a week ahead', () => {
    expect(addDays('2027-03-17', 7)).toBe('2027-03-24');
    expect(addDays('2026-12-30', 7)).toBe('2027-01-06');
  });
});

describe('emails', () => {
  const base = {
    parentName: 'Dana Levi',
    studentName: 'Noa Levi',
    className: 'Grades 1–2',
    date: '2026-12-16',
    startTime: '16:30:00',
    endTime: '17:15:00',
    location: 'Abarbanel 23, top floor',
    wear: 'Leotard and tights',
    studio: 'Creative Ballet Academy',
  };
  it('morning reminder (English) has the time, where and what to wear', () => {
    const e = morningReminderEmail({ ...base, lang: 'en' });
    expect(e.subject).toBe("Reminder: Noa's class (Grades 1–2) today at 4:30");
    expect(e.body).toContain("Hi Dana,");
    expect(e.body).toContain("Noa's class (Grades 1–2) is today at 4:30–5:15.");
    expect(e.body).toContain('Where: Abarbanel 23, top floor');
    expect(e.body).toContain('What to wear: Leotard and tights');
  });
  it('morning reminder (Hebrew) uses 24-hour times', () => {
    const e = morningReminderEmail({ ...base, lang: 'he' });
    expect(e.subject).toBe('תזכורת: השיעור של Noa (Grades 1–2) היום ב-16:30');
    expect(e.body).toContain('16:30–17:15');
    expect(e.body).toContain('איפה: Abarbanel 23, top floor');
  });
  it('leaves out where / what to wear when not set', () => {
    const e = morningReminderEmail({ ...base, lang: 'en', location: null, wear: '' });
    expect(e.body).not.toContain('Where:');
    expect(e.body).not.toContain('What to wear:');
  });
  it('no-class notice names the day', () => {
    expect(noClassEmail({ ...base, date: '2027-03-24', lang: 'en' })).toEqual({
      subject: 'No class for Noa on Wednesday 24 March (15 Adar II)',
      body: "Hi Dana,\n\nJust so you know, there's no class for Noa (Grades 1–2) on Wednesday 24 March (15 Adar II).\n\nSee you at the next class!\nCreative Ballet Academy",
    });
    expect(noClassEmail({ ...base, date: '2027-03-24', lang: 'he' }).subject).toContain('24 במרץ');
  });
  it('without a child (the parent\'s own class) keeps the class wording', () => {
    const e = morningReminderEmail({ ...base, studentName: null, lang: 'en' });
    expect(e.subject).toBe('Reminder: Grades 1–2 today at 4:30');
    expect(noClassEmail({ ...base, studentName: null, date: '2027-03-24', lang: 'en' }).subject)
      .toBe('No class on Wednesday 24 March (15 Adar II)');
  });
  it('sisters get one morning email naming each girl and her class', () => {
    const e = familyMorningReminderEmail({
      lang: 'en', parentName: 'Dana Levi', date: '2026-12-16', wear: 'Leotard', studio: 'CBA',
      classes: [
        { studentName: 'Tamar Levi', className: 'Grades 3–5', startTime: '17:15:00', endTime: '18:00:00', location: 'Abarbanel 23' },
        { studentName: 'Noa Levi', className: 'Grades 1–2', startTime: '16:30:00', endTime: '17:15:00', location: 'Abarbanel 23' },
      ],
    });
    expect(e.subject).toBe("Reminder: Noa and Tamar's classes today from 4:30");
    expect(e.body).toContain('- Noa: Grades 1–2, 4:30–5:15');
    expect(e.body).toContain('- Tamar: Grades 3–5, 5:15–6:00');
    expect(e.body.match(/Where:/g)).toHaveLength(1);
    const he = familyMorningReminderEmail({
      lang: 'he', parentName: 'Dana', date: '2026-12-16', wear: '', studio: 'CBA',
      classes: [
        { studentName: 'נועה', className: 'א׳–ב׳', startTime: '16:30:00', endTime: null, location: null },
        { studentName: 'תמר', className: 'ג׳–ה׳', startTime: '17:15:00', endTime: null, location: null },
      ],
    });
    expect(he.subject).toBe('תזכורת: השיעורים של נועה ותמר היום מ-16:30');
  });
  it('sisters get one no-class notice naming each girl', () => {
    const classes = [
      { studentName: 'Noa', className: 'Grades 1–2', startTime: '16:30:00', endTime: null, location: null },
      { studentName: 'Tamar', className: 'Grades 3–5', startTime: '17:15:00', endTime: null, location: null },
    ];
    const en = familyNoClassEmail({ lang: 'en', parentName: 'Dana', date: '2027-03-24', studio: 'CBA', classes });
    expect(en.subject).toBe('No class for Noa and Tamar on Wednesday 24 March (15 Adar II)');
    expect(en.body).toContain("there's no class for Noa (Grades 1–2) and Tamar (Grades 3–5) on");
    const he = familyNoClassEmail({
      lang: 'he', parentName: 'Dana', date: '2027-03-24', studio: 'CBA',
      classes: classes.map((c, i) => ({ ...c, studentName: i ? 'תמר' : 'נועה' })),
    });
    expect(he.subject.startsWith('אין שיעור לנועה ולתמר ב')).toBe(true);
  });
  it('joinNames', () => {
    expect(joinNames(['Noa'], 'en')).toBe('Noa');
    expect(joinNames(['Noa', 'Tamar', 'Ella'], 'en')).toBe('Noa, Tamar and Ella');
    expect(joinNames(['נועה', 'תמר'], 'he', 'ל')).toBe('לנועה ולתמר');
  });
  it('formatClassTime', () => {
    expect(formatClassTime('12:00:00', 'en')).toBe('12:00');
    expect(formatClassTime('09:05:00', 'he')).toBe('09:05');
  });
});
