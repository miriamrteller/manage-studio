import type { TFunction } from 'i18next';
import { formatTime } from '@shared/format';

export interface ClassTimes {
  day_of_week?: number | null;
  start_time?: string | null;
  end_time?: string | null;
}

/**
 * When a class meets, in the page's language: "Sunday 17:30–18:15" (empty parts left out).
 * One way to write it wherever classes are listed to choose from (bug 24 Dec 2026: the enrol
 * picker showed "Grade 1 · 17:30" and "Grade 1 · 17:15" with no day, because class times were
 * written out three different ways).
 */
export function classWhen(c: ClassTimes, t: TFunction, language: string): string {
  const day = c.day_of_week != null ? t(`form.class.day_${c.day_of_week}`) : '';
  const time = c.start_time
    ? `${formatTime(c.start_time, language)}${c.end_time ? `–${formatTime(c.end_time, language)}` : ''}`
    : '';
  return [day, time].filter(Boolean).join(' ');
}
