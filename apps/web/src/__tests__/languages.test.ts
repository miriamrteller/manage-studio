import { describe, expect, it } from 'vitest';
import { isLanguage, languageOf, otherLanguage, parseLanguage } from '@shared/i18n/languages';

describe('isLanguage', () => {
  it('accepts only the languages OpalSwift writes in', () => {
    expect(isLanguage('he')).toBe(true);
    expect(isLanguage('en')).toBe(true);
    expect(isLanguage('fr')).toBe(false);
    expect(isLanguage('he-IL')).toBe(false);
    expect(isLanguage(undefined)).toBe(false);
  });
});

describe('parseLanguage', () => {
  it('keeps a supported language and turns anything else into null', () => {
    expect(parseLanguage('he')).toBe('he');
    expect(parseLanguage('en')).toBe('en');
    expect(parseLanguage('fr')).toBeNull();
    expect(parseLanguage(null)).toBeNull();
    expect(parseLanguage(7)).toBeNull();
  });
});

describe('languageOf', () => {
  it('reads the language from a code or a locale', () => {
    expect(languageOf('he')).toBe('he');
    expect(languageOf('he-IL')).toBe('he');
    expect(languageOf('HE')).toBe('he');
    expect(languageOf('en-GB')).toBe('en');
  });

  it('falls back to English unless told otherwise', () => {
    expect(languageOf('fr')).toBe('en');
    expect(languageOf(undefined)).toBe('en');
    expect(languageOf('')).toBe('en');
    expect(languageOf(null, 'he')).toBe('he');
    expect(languageOf('fr', 'he')).toBe('he');
    expect(languageOf('en', 'he')).toBe('en');
  });
});

describe('otherLanguage', () => {
  it('swaps Hebrew and English', () => {
    expect(otherLanguage('he')).toBe('en');
    expect(otherLanguage('en')).toBe('he');
  });
});
