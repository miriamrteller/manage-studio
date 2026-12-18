import { describe, expect, it } from 'vitest';
import {
  ADULT_AGE,
  ageAt,
  ageRangeToDobBounds,
  fitsAgeBand,
  isMinor,
  parseLocalDate,
  personAgeAtSeasonStart,
} from '@shared/age';

const on = (isoDate: string) => parseLocalDate(isoDate);

describe('ageAt', () => {
  it('counts whole years, turning a year older on the birthday', () => {
    expect(ageAt('2015-06-15', on('2026-06-14'))).toBe(10);
    expect(ageAt('2015-06-15', on('2026-06-15'))).toBe(11);
  });

  it('is NaN for anything but YYYY-MM-DD', () => {
    expect(ageAt('', on('2026-01-01'))).toBeNaN();
    expect(ageAt('not-a-date', on('2026-01-01'))).toBeNaN();
  });
});

describe('isMinor matches the database (date_of_birth > today - 18 years)', () => {
  it('is under 18 until the 18th birthday', () => {
    const today = on('2026-11-03');
    expect(isMinor('2008-11-10', today)).toBe(true);
    expect(isMinor('2008-11-04', today)).toBe(true);
    expect(isMinor('2008-11-03', today)).toBe(false);
    expect(isMinor('2008-10-25', today)).toBe(false);
    expect(isMinor('2015-01-01', today)).toBe(true);
    expect(isMinor('1990-06-15', today)).toBe(false);
  });

  it('turns a 29 February birthday 18 on 1 March in a common year', () => {
    expect(isMinor('2008-02-29', on('2026-02-28'))).toBe(true);
    expect(isMinor('2008-02-29', on('2026-03-01'))).toBe(false);
  });

  it('treats an unreadable date of birth as adult', () => {
    expect(isMinor('not-a-date', on('2026-01-01'))).toBe(false);
  });

  it('uses 18 as the age of majority', () => {
    expect(ADULT_AGE).toBe(18);
  });
});

describe('fitsAgeBand', () => {
  const band = { min_age: 5, max_age: 7 };
  const seasonStart = on('2026-09-01');

  it('checks the age on the first day of the season', () => {
    expect(fitsAgeBand('2021-09-01', band, seasonStart)).toBe(true);
    expect(fitsAgeBand('2021-09-02', band, seasonStart)).toBe(false);
    expect(fitsAgeBand('2018-09-02', band, seasonStart)).toBe(true);
    expect(fitsAgeBand('2018-09-01', band, seasonStart)).toBe(false);
  });

  it('is null without a date of birth, and never refuses on an unknown', () => {
    expect(fitsAgeBand(null, band, seasonStart)).toBeNull();
    expect(fitsAgeBand('2010-01-01', {}, seasonStart)).toBe(true);
    expect(fitsAgeBand('2010-01-01', band, null)).toBe(true);
    expect(fitsAgeBand('nonsense', band, seasonStart)).toBe(true);
  });
});

describe('personAgeAtSeasonStart', () => {
  it('is the age on the season start, or null when it cannot be read', () => {
    expect(personAgeAtSeasonStart('2020-05-02', '2026-05-01')).toBe(5);
    expect(personAgeAtSeasonStart('nonsense', '2026-05-01')).toBeNull();
  });
});

describe('ageRangeToDobBounds', () => {
  it('turns an age range into the dates of birth it covers', () => {
    expect(ageRangeToDobBounds(5, 7, on('2026-09-01'))).toEqual({ maxDob: '2021-09-01', minDob: '2018-09-02' });
    for (const dob of ['2021-09-01', '2018-09-02']) expect(ageAt(dob, on('2026-09-01'))).toBeGreaterThanOrEqual(5);
    expect(ageAt('2018-09-02', on('2026-09-01'))).toBeLessThanOrEqual(7);
  });
});
