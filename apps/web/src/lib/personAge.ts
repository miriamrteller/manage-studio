import { formatCalendarDay, formatDate, localeFor } from '@shared/format';
import type { TFunction } from 'i18next';
import { ageAt, isAdultAge, parseLocalDate } from '@shared/age';

/** User-facing age for a person row (never a specific number above 17). */
export function formatPersonAgeLabel(age: number, t: TFunction): string {
  if (isAdultAge(age)) return t('pages.students.age_adult');
  return String(age);
}

export function personAgeLabel(dateOfBirth: string | null | undefined): string | null {
  if (!dateOfBirth) return null;
  const age = ageAt(dateOfBirth);
  if (Number.isNaN(age)) return null;
  if (isAdultAge(age)) return null;
  return String(age);
}

export function personAgeDisplayLabel(
  dateOfBirth: string | null | undefined,
  t: TFunction,
): string | null {
  if (!dateOfBirth) return null;
  const age = ageAt(dateOfBirth);
  if (Number.isNaN(age)) return null;
  return formatPersonAgeLabel(age, t);
}

/** User-facing DOB: minors get a calendar date; adults never see a specific date. */
export function formatPersonDateOfBirthDisplay(
  dateOfBirth: string | null | undefined,
  t: TFunction,
  locale?: string,
): string | null {
  if (!dateOfBirth) return null;
  const age = ageAt(dateOfBirth);
  if (Number.isNaN(age)) return null;
  if (isAdultAge(age)) return t('pages.students.age_adult');
  // "12 September 2020": never 12/09/2020, which reads as December in some places.
  return formatDate(parseLocalDate(dateOfBirth), localeFor(locale));
}

/** A birthday without the year: "14 March" / "14 במרץ". Null when none is saved. */
export function formatPersonBirthday(dateOfBirth: string | null | undefined, locale?: string): string | null {
  if (!dateOfBirth || !/^\d{4}-\d{2}-\d{2}/.test(dateOfBirth)) return null;
  return formatCalendarDay(dateOfBirth.slice(0, 10), localeFor(locale), { month: 'long', year: undefined });
}

export function enrolmentShowingForAgeMessage(studentAge: number, t: TFunction): string {
  if (isAdultAge(studentAge)) {
    return t('pages.enrolment.showing_for_age_18_plus');
  }
  return t('pages.enrolment.showing_for_age', { age: studentAge });
}

export function enrolmentAgeMismatchMessage(
  studentAge: number,
  classAges: string,
  t: TFunction,
): string {
  if (isAdultAge(studentAge)) {
    return t('pages.enrolment.selected_class_age_mismatch_adult', { classAges });
  }
  return t('pages.enrolment.selected_class_age_mismatch', { age: studentAge, classAges });
}

export function enrolmentNoClassesAgeHint(studentAge: number, t: TFunction): string {
  if (isAdultAge(studentAge)) {
    return t('pages.enrolment.no_classes_for_age_hint_adult');
  }
  return t('pages.enrolment.no_classes_for_age_hint', { age: studentAge });
}

/** Inline age line for enrolment student pickers (e.g. "Age 5" or "Adult"). */
export function formatEnrolmentStudentAgeLine(
  dateOfBirth: string | null | undefined,
  t: TFunction,
): string | null {
  if (!dateOfBirth) return null;
  const age = ageAt(dateOfBirth);
  if (Number.isNaN(age)) return null;
  if (isAdultAge(age)) return t('pages.students.age_adult');
  return t('pages.enrolment.student_age', { age });
}

/** Inline age line for person search (e.g. "Age 5" or "Adult"). */
export function formatPersonSearchAgeLine(
  dateOfBirth: string | null | undefined,
  t: TFunction,
): string | null {
  if (!dateOfBirth) return null;
  const age = ageAt(dateOfBirth);
  if (Number.isNaN(age)) return null;
  if (isAdultAge(age)) return t('person_search.adult');
  return t('person_search.age', { age });
}
