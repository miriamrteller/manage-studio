/**
 * The one money formatter and the one amount-box conversion (packages/shared).
 * Run: pnpm -C apps/web test money.test.ts
 */
import { describe, expect, it } from 'vitest';
import { formatCurrency, localeFor } from '@shared/format';
import { shopCartTotalMinor } from '@shared/shopCart';
import {
  amountInputFromMinor,
  majorToMinor,
  minorToDecimalString,
  minorToMajor,
  parseAmountInput,
} from '@shared/money';

describe('localeFor', () => {
  it('maps app languages and keeps locales', () => {
    expect(localeFor('he')).toBe('he-IL');
    expect(localeFor('en')).toBe('en-GB');
    expect(localeFor('he-IL')).toBe('he-IL');
    expect(localeFor('en-GB')).toBe('en-GB');
    expect(localeFor(undefined)).toBe('he-IL');
  });
});

describe('formatCurrency', () => {
  it('gives the same text for a language and its locale', () => {
    expect(formatCurrency(125050, 'ILS', 'en')).toBe(formatCurrency(125050, 'ILS', 'en-GB'));
    expect(formatCurrency(125050, 'ILS', 'he')).toBe(formatCurrency(125050, 'ILS', 'he-IL'));
  });

  it('shows whole amounts without decimals and keeps agorot', () => {
    expect(formatCurrency(35000, 'ILS', 'en')).toBe('₪350');
    expect(formatCurrency(35050, 'ILS', 'en')).toBe('₪350.50');
  });
});

describe('minor and major units', () => {
  it('round-trips without float error', () => {
    expect(majorToMinor(19.99)).toBe(1999);
    expect(majorToMinor(0.1 + 0.2)).toBe(30);
    expect(minorToMajor(1999)).toBe(19.99);
    expect(minorToDecimalString(12345)).toBe('123.45');
    expect(minorToDecimalString(100)).toBe('1.00');
  });
});

describe('amount boxes', () => {
  it('shows an amount the way people type it', () => {
    expect(amountInputFromMinor(35000)).toBe('350');
    expect(amountInputFromMinor(35050)).toBe('350.50');
    expect(amountInputFromMinor(null)).toBe('');
    expect(amountInputFromMinor(0)).toBe('');
    expect(amountInputFromMinor(0, { allowZero: true })).toBe('0');
  });

  it('reads whole and decimal amounts, a decimal comma and thousands', () => {
    expect(parseAmountInput('350')).toBe(35000);
    expect(parseAmountInput(' 350.5 ')).toBe(35050);
    expect(parseAmountInput('350,50')).toBe(35050);
    expect(parseAmountInput('12,5')).toBe(1250);
    expect(parseAmountInput('1,250')).toBe(125000);
    expect(parseAmountInput('1,250.50')).toBe(125050);
    expect(parseAmountInput('₪ 1 250')).toBe(125000);
  });

  it('refuses empty, negative and malformed amounts, and zero unless allowed', () => {
    for (const bad of ['', '0', '-5', 'abc', '1.234', '12.', '1.2.3']) expect(parseAmountInput(bad)).toBeNull();
    expect(parseAmountInput('0', { allowZero: true })).toBe(0);
  });

  it('reads back what it shows', () => {
    for (const minor of [1, 99, 100, 35050, 125000]) {
      expect(parseAmountInput(amountInputFromMinor(minor))).toBe(minor);
    }
  });
});

describe('studio shop cart total', () => {
  it('adds each line at its price times its quantity', () => {
    expect(shopCartTotalMinor([])).toBe(0);
    expect(shopCartTotalMinor([{ item: { price_minor: 4500 }, quantity: 2 }, { item: { price_minor: 1250 }, quantity: 1 }])).toBe(10250);
  });
});
