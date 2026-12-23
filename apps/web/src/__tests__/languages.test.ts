import { describe, expect, it } from 'vitest';
import i18next from 'i18next';
import {
  LANGUAGES,
  LIVE_LANGUAGES,
  defineLanguages,
  directionOf,
  fallbackChain,
  isLanguage,
  languageInfo,
  languageOf,
  localeOf,
  otherLanguage,
  parseLanguage,
  pickText,
  pluralFormsOf,
  type LanguageInfo,
} from '@shared/i18n/languages';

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
    expect(languageOf('en_GB')).toBe('en');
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

describe('the language list', () => {
  it('has English and Hebrew live, each with its direction and locale', () => {
    expect(LIVE_LANGUAGES).toEqual(['en', 'he']);
    expect(directionOf('en')).toBe('ltr');
    expect(directionOf('he')).toBe('rtl');
    expect(localeOf('en')).toBe('en-GB');
    expect(localeOf('he-IL')).toBe('he-IL');
    expect(languageInfo('he').nativeName).toBe('עברית');
  });

  it('gives English and Hebrew no fallback, so a Hebrew screen never downloads English', () => {
    expect(fallbackChain('en')).toEqual(['en']);
    expect(fallbackChain('he')).toEqual(['he']);
  });
});

/**
 * A made-up language that never ships (code qaa is set aside for private use). It runs right to
 * left, counts like Russian, and is not live: the rules must handle it without any code change.
 */
const TEST_LANGUAGE = {
  code: 'qaa',
  nativeName: 'Test',
  englishName: 'Test language',
  direction: 'rtl',
  locale: 'ru-RU',
  fallback: 'en',
  live: false,
  legalApproved: false,
} as const satisfies LanguageInfo;

describe('a third language', () => {
  const withTest = defineLanguages([...LANGUAGES, TEST_LANGUAGE]);

  it('is known once it is in the list, from a code or a locale', () => {
    expect(withTest.isLanguage('qaa')).toBe(true);
    expect(withTest.languageOf('qaa-IL')).toBe('qaa');
    expect(isLanguage('qaa')).toBe(false);
  });

  it('takes its direction and locale from the list, not from "is it Hebrew"', () => {
    expect(withTest.directionOf('qaa')).toBe('rtl');
    expect(withTest.isRightToLeft('qaa')).toBe(true);
    expect(withTest.localeOf('qaa')).toBe('ru-RU');
  });

  it('falls back to English for wording it lacks', () => {
    expect(withTest.fallbackChain('qaa')).toEqual(['qaa', 'en']);
  });

  it('needs the plural forms of its locale', () => {
    expect(withTest.pluralFormsOf('qaa').sort()).toEqual(['few', 'many', 'one', 'other']);
    expect(pluralFormsOf('he').sort()).toEqual(['one', 'other', 'two']);
    expect(pluralFormsOf('en').sort()).toEqual(['one', 'other']);
  });

  it('is not shown to studios or clients until it is live', () => {
    expect(withTest.liveLanguages).toEqual(['en', 'he']);
    expect(withTest.parseLiveLanguage('qaa')).toBeNull();
    expect(withTest.parseLanguage('qaa')).toBe('qaa');
  });
});

describe('wording in a language with more plural forms', () => {
  it('picks the right form for each count, and English for a key not translated yet', async () => {
    // A real code here, because i18next picks plural rules by language code.
    const i18n = i18next.createInstance();
    await i18n.init({
      lng: 'ru',
      fallbackLng: { ru: ['en'] },
      resources: {
        en: { translation: { lesson_one: '{{count}} lesson', lesson_other: '{{count}} lessons', save: 'Save' } },
        ru: {
          translation: {
            lesson_one: '{{count}} урок',
            lesson_few: '{{count}} урока',
            lesson_many: '{{count}} уроков',
            lesson_other: '{{count}} урока',
          },
        },
      },
      interpolation: { escapeValue: false },
    });
    expect(i18n.t('lesson', { count: 1 })).toBe('1 урок');
    expect(i18n.t('lesson', { count: 3 })).toBe('3 урока');
    expect(i18n.t('lesson', { count: 5 })).toBe('5 уроков');
    expect(i18n.t('save')).toBe('Save');
  });
});

describe('pickText', () => {
  it("shows studio-written text in the reader's language, else the other language", () => {
    expect(pickText({ en: 'Hall', he: 'אולם' }, 'he')).toBe('אולם');
    expect(pickText({ en: 'Hall', he: 'אולם' }, 'en')).toBe('Hall');
    expect(pickText({ en: 'Hall', he: '' }, 'he')).toBe('Hall');
    expect(pickText({ en: null, he: 'אולם' }, 'en')).toBe('אולם');
    expect(pickText({}, 'en')).toBe('');
  });
});
