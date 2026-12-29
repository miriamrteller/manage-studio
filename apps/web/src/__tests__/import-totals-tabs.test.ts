/**
 * A tab that only holds totals starts as "Don't import", so the same money isn't counted twice
 * (owner, 29 Dec 2026). A tab that could hold real payments is never taken for one: every row of
 * it still comes in.
 */
import { describe, expect, it } from 'vitest';
import type { Cell } from '@/features/finance-admin/import/readSpreadsheet';
import { sortTabs } from '@/features/import/sortTabs';

/** Beside a tab of payments, as in a studio's own file. */
const payments = { name: 'Payments', rows: [['Date', 'Amount'], ['07/03/2025', 120]] as Cell[][] };
const kindOf = (name: string, rows: Cell[][]) => sortTabs([{ name, rows }, payments])[0];

describe('a tab of totals starts left out', () => {
  it.each<[string, Cell[][]]>([
    ['Totals by month', [['Month', 'Amount'], ['January', 900], ['February', 700]]],
    ['Yearly summary', [['Year', 'Total'], [2024, 9000], [2025, 25000]]],
    ['סיכום לפי חודש', [['חודש', 'סכום'], ['ינואר', 900], ['פברואר', 700]]],
    ['סה"כ', [['קטגוריה', 'סכום'], ['שכירות', 900]]],
    ['2025', [['Month', 'Income', 'Expenses', 'Profit'], ['Jan', 900, 200, 700], ['Feb', 700, 100, 600], ['Total', 1600, 300, 1300]]],
    ['גיליון4', [['חודש', 'הכנסות', 'הוצאות'], ['ינואר', 900, 200], ['פברואר', 700, 100]]],
  ])('%s', (name, rows) => {
    expect(kindOf(name, rows)).toMatchObject({ kind: 'skip', totals: true });
  });
});

describe('a tab that could hold real payments always comes in', () => {
  it.each<[string, Cell[][]]>([
    // Rent paid each month, with no dates and nothing that says it is a total.
    ['Rent', [['Month', 'Amount'], ['January', 900], ['February', 900]]],
    ['Rent and bills', [['Month', 'Rent', 'Electricity', 'Total'], ['January', 900, 100, 1000], ['February', 900, 120, 1020]]],
    ['Teachers', [['Month', 'Name', 'Income', 'Expenses'], ['January', 'Teacher A', 900, 0], ['February', 'Teacher B', 700, 0]]],
    // Named like totals, but with something only a real payment has.
    ['Total payments', [['Date', 'Amount'], ['07/03/2025', 120]]],
    ['Summary', [['When', 'Amount'], ['2025-03-07', 120]]],
    ['Totals', [['Receipt number', 'Amount'], ['1038', 120]]],
    ['Summary 2025', [['Name', 'Payment method', 'Amount'], ['Client A', 'Bit', 120]]],
    // Names that only look like it.
    ['Balance class', [['Name', 'Amount'], ['Client A', 120]]],
    ['Netball', [['Month', 'Amount'], ['January', 120]]],
    // A month twice is payments, not one line per month.
    ['Sheet3', [['Month', 'Income', 'Expenses'], ['January', 900, 0], ['January', 0, 200]]],
  ])('%s', (name, rows) => {
    expect(kindOf(name, rows).kind).toBe('money');
    expect(kindOf(name, rows).totals).toBeUndefined();
  });

  it('a summary with no amounts in it is not a tab of totals', () => {
    expect(kindOf('Summary', [['Name', 'Email'], ['Client A', 'a@example.test']])).toEqual({ name: 'Summary', rows: 1, kind: 'clients' });
  });

  it('totals come in when no other tab has the money they add up', () => {
    const totals = { name: 'Summary 2025', rows: [['Month', 'Amount'], ['January', 900]] as Cell[][] };
    const people = { name: 'People', rows: [['Name', 'Email'], ['Client A', 'a@example.test']] as Cell[][] };
    expect(sortTabs([totals, people])).toEqual([
      { name: 'Summary 2025', rows: 1, kind: 'money' },
      { name: 'People', rows: 1, kind: 'clients' },
    ]);
    expect(sortTabs([totals, people, payments])[0]).toEqual({ name: 'Summary 2025', rows: 1, kind: 'skip', totals: true });
  });
});
