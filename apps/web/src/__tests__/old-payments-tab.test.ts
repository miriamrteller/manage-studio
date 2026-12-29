import { describe, expect, it } from 'vitest';
import { RELEASES } from '@shared/releases';
import { navigationConfig, navHintKey } from '@/components/Navigation/navigationConfig';
import { importPath } from '@/lib/importPath';
import { oldPaymentsSummary } from '@/features/finance-admin/todo/useOldPayments';
import { OLD_PAYMENTS_PATH, OLD_PAYMENTS_RELEASE } from '@/features/finance-admin/todo/paymentsTodo';
import en from '@/i18n/en.json';
import he from '@/i18n/he.json';

/**
 * Owner, 29 Dec 2026: "move the 'old payments that need receipts' to a new tab next to import
 * sheets, not stuck at the bottom under all the imports".
 */
describe('Finance › Old payment receipts', () => {
  const finance = navigationConfig.filter((item) => item.area === 'finance');

  it('is the tab straight after Import sheets, shown while imported payments wait for a receipt', () => {
    const at = finance.findIndex((item) => item.path === OLD_PAYMENTS_PATH);
    expect(at).toBeGreaterThan(0);
    expect(finance[at - 1].path).toBe(importPath('money'));
    expect(finance[at].onlyWith).toBe('imported_payments');
    expect(finance[at].releaseId).toBe(OLD_PAYMENTS_RELEASE);
    expect(RELEASES.some((r) => r.id === OLD_PAYMENTS_RELEASE)).toBe(true);
  });

  it('has its name, its line and its What\'s new in both languages', () => {
    for (const lang of [en, he] as Array<Record<string, any>>) {
      expect(lang.nav.tab.old_payments).toBeTruthy();
      expect(lang.nav.tab.waiting_count_other).toContain('{{count}}');
      const hint = navHintKey(finance.find((item) => item.path === OLD_PAYMENTS_PATH)!)!.split('.');
      expect(lang.nav.hint[hint[2]]).toBeTruthy();
      expect(lang.whats_new.items[OLD_PAYMENTS_RELEASE].title).toBeTruthy();
      expect(lang.import_page.start_here.see_old_payments).toBeTruthy();
    }
  });

  it('counts the payments still waiting for a receipt the way the list does', () => {
    const row = { payment_id: null, receipt_number: null, receipt_book: null, amount_minor: 1000 };
    expect(oldPaymentsSummary([])).toEqual({ total: 0, waiting: 0 });
    expect(
      oldPaymentsSummary([
        row,
        { ...row, payment_id: 'p1' },
        { ...row, receipt_number: '17' },
        { ...row, amount_minor: -500 },
        row,
      ]),
    ).toEqual({ total: 5, waiting: 2 });
  });
});
