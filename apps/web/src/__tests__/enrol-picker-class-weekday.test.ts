/**
 * Bug 24 Dec 2026 (workflow audit): enrolling a student from their page listed two classes with
 * the same name by time only ("Grade 1 · 17:30", "Grade 1 · 17:15"), with no day, because class
 * times were written out in different ways. Now the lists people choose a class from write it
 * one way, with the day.
 * Run: pnpm -C apps/web test enrol-picker-class-weekday
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import i18n from '@/i18n/i18n';
import { classWhen } from '@/lib/classWhen';

describe('a class is always named with its day', () => {
  it('writes the day and the times, in the page language', async () => {
    await i18n.changeLanguage('en');
    expect(classWhen({ day_of_week: 0, start_time: '17:30:00', end_time: '18:15:00' }, i18n.t, 'en')).toBe('Sunday 17:30–18:15');
    await i18n.changeLanguage('he');
    expect(classWhen({ day_of_week: 0, start_time: '17:30:00' }, i18n.t, 'he')).toMatch(/^יום ראשון|^ראשון/);
    await i18n.changeLanguage('en');
  });

  it('every class picker uses the one rule', () => {
    const src = join(__dirname, '..');
    for (const f of [
      'features/enrolment/components/AdminEnrolStudentModal.tsx',
      'features/classes/components/MoveStudentsDialog.tsx',
      'features/client-actions/ClassLinkPicker.tsx',
    ]) {
      expect(readFileSync(join(src, f), 'utf8'), f).toContain('classWhen(');
    }
  });
});
