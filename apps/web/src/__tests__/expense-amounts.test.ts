import { describe, it, expect } from 'vitest';
import { computeExpenseAmounts, isExpenseVatValid, sumExpenseVat } from '@/features/finance-admin/lib/expenseAmounts';

describe('computeExpenseAmounts', () => {
  it('keeps the total when there is no VAT', () => {
    expect(computeExpenseAmounts({ amountMinor: 200000 })).toEqual({
      pretaxAmountMinor: 200000,
      vatAmountMinor: 0,
      totalAmountMinor: 200000,
    });
  });

  it('splits off the VAT printed on the receipt, total unchanged', () => {
    expect(computeExpenseAmounts({ amountMinor: 24800, vatMinor: 3783 })).toEqual({
      pretaxAmountMinor: 21017,
      vatAmountMinor: 3783,
      totalAmountMinor: 24800,
    });
  });
});

describe('isExpenseVatValid', () => {
  it('allows no VAT, or VAT below the total', () => {
    expect(isExpenseVatValid(1000, 0)).toBe(true);
    expect(isExpenseVatValid(1000, 153)).toBe(true);
  });
  it('refuses VAT equal to or above the total, or negative', () => {
    expect(isExpenseVatValid(1000, 1000)).toBe(false);
    expect(isExpenseVatValid(1000, 1200)).toBe(false);
    expect(isExpenseVatValid(1000, -1)).toBe(false);
  });
});

describe('sumExpenseVat', () => {
  it('adds totals and VAT, corrections subtracting', () => {
    expect(
      sumExpenseVat([
        { total_amount_minor: 11800, vat_amount_minor: 1800 },
        { total_amount_minor: 5000, vat_amount_minor: 0 },
        { total_amount_minor: -11800, vat_amount_minor: -1800 },
      ]),
    ).toEqual({ totalMinor: 5000, vatMinor: 0 });
  });
});
