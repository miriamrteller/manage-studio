import { describe, expect, it } from 'vitest';
import { bundles as en } from '@/i18n/bundles.en';
import { bundles as he } from '@/i18n/bundles.he';
import i18n, { i18nReady } from '@/i18n/i18n';

/**
 * Each language loads on its own and never falls back to the other (i18n.ts), so a key
 * written in one language only would show as a bare key in the other. Hebrew may add
 * plural forms English doesn't have (_two, _many).
 */
const keysOf = (value: unknown, prefix = ''): string[] =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? Object.entries(value).flatMap(([key, inner]) => keysOf(inner, `${prefix}${key}.`))
    : [prefix.slice(0, -1)];

const HEBREW_ONLY_PLURALS = /_(two|many)$/;

describe('English and Hebrew wording', () => {
  it('have the same namespaces', () => {
    expect(Object.keys(he).sort()).toEqual(Object.keys(en).sort());
  });

  it.each(Object.keys(en))('namespace %s has every English key in Hebrew too', (namespace) => {
    const hebrew = new Set(keysOf(he[namespace as keyof typeof he]));
    const missing = keysOf(en[namespace as keyof typeof en]).filter((key) => !hebrew.has(key));
    expect(missing).toEqual([]);
  });

  it.each(Object.keys(he))('namespace %s has every Hebrew key in English too', (namespace) => {
    const english = new Set(keysOf(en[namespace as keyof typeof en]));
    const extra = keysOf(he[namespace as keyof typeof he]).filter(
      (key) => !english.has(key) && !(HEBREW_ONLY_PLURALS.test(key) && english.has(key.replace(HEBREW_ONLY_PLURALS, '_one'))),
    );
    expect(extra).toEqual([]);
  });
});

describe('switching language', () => {
  it('shows the new language once its wording has loaded', async () => {
    await i18nReady;
    await i18n.changeLanguage('he');
    expect(i18n.t('common.save')).toBe('שמירה');
    await i18n.changeLanguage('en');
    expect(i18n.t('common.save')).toBe('Save');
  });
});
