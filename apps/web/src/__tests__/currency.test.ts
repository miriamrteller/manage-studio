import { describe, expect, it } from 'vitest';
import { currencyOf, DEFAULT_CURRENCY } from '@shared/currency';

describe('currencyOf', () => {
  it('takes the first currency given, in capitals', () => {
    expect(currencyOf('usd', 'ILS')).toBe('USD');
    expect(currencyOf(null, 'eur')).toBe('EUR');
    expect(currencyOf(undefined, ' gbp ')).toBe('GBP');
  });

  it('skips empty and non-text values', () => {
    expect(currencyOf('', '  ', 7, 'USD')).toBe('USD');
  });

  it('falls back to the default currency', () => {
    expect(currencyOf()).toBe(DEFAULT_CURRENCY);
    expect(currencyOf(null, undefined, '')).toBe(DEFAULT_CURRENCY);
    expect(DEFAULT_CURRENCY).toBe('ILS');
  });
});
