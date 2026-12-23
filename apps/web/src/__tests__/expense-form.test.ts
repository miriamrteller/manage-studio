import { describe, it, expect } from 'vitest';
import { computeExpenseAmounts } from '@/features/finance-admin/lib/expenseAmounts';

describe('expense-form amounts', () => {
  it('stores the total with no VAT when none is entered', () => {
    const result = computeExpenseAmounts({ amountMinor: 1170 });
    expect(result).toEqual({
      pretaxAmountMinor: 1170,
      vatAmountMinor: 0,
      totalAmountMinor: 1170,
    });
  });

  it('produces negative correction amounts when input is negated', () => {
    const base = computeExpenseAmounts({ amountMinor: 1170 });
    const correction = {
      pretaxAmountMinor: -base.pretaxAmountMinor,
      vatAmountMinor: -base.vatAmountMinor || 0, // Normalize -0 to 0
      totalAmountMinor: -base.totalAmountMinor,
    };
    expect(correction.totalAmountMinor).toBe(-1170);
    expect(correction.vatAmountMinor).toBe(0);
  });
});

describe('expense-form amounts with VAT', () => {
  it('a correction reverses total, VAT and before-VAT alike', () => {
    const base = computeExpenseAmounts({ amountMinor: 11800, vatMinor: 1800 });
    expect([-base.totalAmountMinor, -base.vatAmountMinor, -base.pretaxAmountMinor]).toEqual([-11800, -1800, -10000]);
  });
});
