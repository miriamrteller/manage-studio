/** copy() in packages/shared/src/i18n/copy.ts: server wording per language, with plurals and fallbacks. */
import { describe, expect, it } from 'vitest';
import { copy } from '@shared/i18n/copy';
import en from '../../../../packages/shared/src/i18n/copy-en.json';
import he from '../../../../packages/shared/src/i18n/copy-he.json';

const PLURAL = /_(zero|one|two|few|many|other)$/;
const keysOf = (value: unknown, prefix = ''): string[] =>
  typeof value === 'object' && value !== null
    ? Object.entries(value).flatMap(([key, inner]) => keysOf(inner, `${prefix}${key}.`))
    : [prefix.slice(0, -1)];
/** Plural keys count once, as their base key, since languages have different forms. */
const baseKeys = (tree: unknown) => [...new Set(keysOf(tree).map((key) => key.replace(PLURAL, '')))].sort();

describe('server wording', () => {
  it('has the same keys in English and Hebrew', () => {
    expect(baseKeys(he)).toEqual(baseKeys(en));
  });

  it('fills in values and picks the plural form for the count', () => {
    expect(copy('en', 'photo_shop.photos', { count: 1 })).toBe('1 photo');
    expect(copy('en', 'photo_shop.photos', { count: 4 })).toBe('4 photos');
    expect(copy('he', 'photo_shop.photos', { count: 1 })).toBe('תמונה אחת');
    expect(copy('he', 'photo_shop.photos', { count: 2 })).toBe('2 תמונות');
    expect(copy('en', 'photo_shop.pay_direct.subject', { studio: 'Studio Ray' })).toBe('Your photo order from Studio Ray: how to pay');
  });

  it('shows the key, never a blank, when wording is missing', () => {
    expect(copy('en', 'no.such.key')).toBe('no.such.key');
  });
});
