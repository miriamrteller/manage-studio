/**
 * "Unsure" receipts are also shown when no answer came at all (a time-out or a network error,
 * process-queue-row.ts), so the words must not say the provider answered. Merge-thread read of
 * #1457, 1 Jan 2027.
 * Run: pnpm -C apps/web test unsure-wording-no-answer.test.ts
 */
import { describe, expect, it } from 'vitest';
import en from '../i18n/en.json';
import he from '../i18n/he.json';

const texts = (l: typeof en) => [l.finance.receipt_box.unsure, l.finance.import.receipts.refusal.unsure];

describe('unsure receipt wording is true when no answer came', () => {
  it('says we could not get a clear answer, never what the answer said', () => {
    for (const text of texts(en)) {
      expect(text).toMatch(/couldn't get a clear answer/);
      expect(text).not.toMatch(/answer didn't say|didn't answer/);
    }
    for (const text of texts(he as unknown as typeof en)) {
      expect(text).toMatch(/לא קיבלנו .*תשובה ברורה/);
      expect(text).not.toMatch(/מהתשובה של/);
    }
  });
});
