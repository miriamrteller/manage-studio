/**
 * Bug, 29 Dec 2026: "How it works" on the Import page said to press Make receipt next to the payment
 * "below", after receipts for imported payments had moved to Finance › Payments received › Receipts.
 */
import { describe, expect, it } from 'vitest';
import en from '../i18n/en.json';
import he from '../i18n/he.json';

describe('Import page: where receipts for imported payments are made', () => {
  it('leads to Finance in both languages, not to a list on the page', () => {
    expect(en.finance.import.notice_history).toContain('Finance › Payments received › Receipts');
    expect(en.finance.import.notice_history).not.toMatch(/below/);
    expect(he.finance.import.notice_history).toContain('בכספים › תשלומים שהתקבלו › קבלות');
    expect(he.finance.import.notice_history).not.toContain('למטה');
  });
});
