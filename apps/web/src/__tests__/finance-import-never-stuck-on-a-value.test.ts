/**
 * Bug (24 Dec 2026): a studio's sheet was refused because its rows had no date. Owner rule:
 * nothing in a sheet ever stops an import. Rows missing a date, an amount or their type come in
 * as "still to do" rows with the full row from the sheet; they are never dropped.
 */
import { describe, expect, it } from 'vitest';
import {
  buildImportRows,
  guessColumns,
  headerNames,
  moneyRowFingerprint,
  moneyRowKey,
  type ImportSettings,
} from '@/features/finance-admin/import/importRows';
import { fillFor, missingAfterDraft } from '@/features/finance-admin/import/StillToDo';
import type { WaitingRow } from '@/features/finance-admin/import/financeImportService';

const header = ['Date', 'Recipient Name', 'Income or Expense', 'NIS equivalent', 'Notes'];
const columns = guessColumns(headerNames(header, header.length));
const settings: ImportSettings = {
  sheetKind: 'mixed',
  columns,
  kindValues: { income: 'income', expense: 'expense' },
  categoryChoices: { '': { categoryId: 'cat-other' } },
  dateOrder: 'day',
};

describe('finance import never gets stuck on a value', () => {
  const sheet = [
    header,
    ['03/02/2025', 'Client A', 'Income', 450, 'all fine'],
    ['end of Feb', 'Client B', 'Income', 300, 'no date we can read'],
    ['', 'Client C', 'Income', 'about 200', 'no date, no amount'],
    ['05/02/2025', 'Print shop', '', 80, 'no type'],
    ['', '', '', '', 'only a note'],
  ];

  it('imports every row: complete ones as money, the rest waiting with the full row', () => {
    const result = buildImportRows(sheet, 0, settings, '2026-12-24');
    expect(result.rows).toHaveLength(1);
    expect(result.waiting.map((w) => [w.waiting.row_number, w.waiting.needs])).toEqual([
      [3, ['date']],
      [4, ['date', 'amount']],
      [5, ['type']],
      [6, ['type', 'date', 'amount']],
    ]);
    const b = result.waiting[0];
    expect(b.waiting.cells).toEqual([
      { label: 'Date', value: 'end of Feb' },
      { label: 'Recipient Name', value: 'Client B' },
      { label: 'Income or Expense', value: 'Income' },
      { label: 'NIS equivalent', value: '300' },
      { label: 'Notes', value: 'no date we can read' },
    ]);
    expect(b).toMatchObject({ kind: 'income', amount_minor: 30000, name: 'Client B' });
    expect(b.date).toBeUndefined();
  });

  it('gives waiting rows stable fingerprints, different for identical rows', () => {
    const twice = [header, sheet[2], sheet[2]];
    const a = buildImportRows(twice, 0, settings, '2026-12-24').waiting;
    const b = buildImportRows(twice, 0, settings, '2026-12-24').waiting;
    expect(a[0].fingerprint).not.toBe(a[1].fingerprint);
    expect(a.map((w) => w.fingerprint)).toEqual(b.map((w) => w.fingerprint));
  });

  it('a filled-in row gets the fingerprint the corrected sheet would give it', () => {
    const row: WaitingRow = {
      id: 'w1', batch_id: 'b1', row_number: 3, needs: ['date'], date_reason: 'no_date',
      row_data: { kind: 'income', amount_minor: 30000, name: 'Client B' },
      cells: [], created_at: '', file_name: 'book.xlsx', sheet_name: null,
    };
    expect(missingAfterDraft(row, {})).toEqual(['date']);
    expect(missingAfterDraft(row, { date: '2025-02-27' })).toEqual([]);
    const fill = fillFor(row, { date: '2025-02-27' });
    expect(fill).toEqual({
      id: 'w1',
      date: '2025-02-27',
      fingerprint: moneyRowFingerprint(moneyRowKey('income', '2025-02-27', 30000, 'Client B', undefined, undefined)),
    });
    const corrected = buildImportRows(
      [header, ['27/02/2025', 'Client B', 'Income', 300, 'no date we can read']], 0, settings, '2026-12-24',
    );
    expect(corrected.rows[0].fingerprint).toBe(fill.fingerprint);
  });

  it('an expense filled in with a negative amount is saved as a positive one', () => {
    const row: WaitingRow = {
      id: 'w2', batch_id: 'b1', row_number: 5, needs: ['type', 'amount'], date_reason: null,
      row_data: { date: '2025-02-05', name: 'Print shop' }, cells: [], created_at: '', file_name: null, sheet_name: null,
    };
    expect(missingAfterDraft(row, { kind: 'expense', amount: '0' })).toEqual(['amount']);
    expect(fillFor(row, { kind: 'expense', amount: '-80' })).toMatchObject({ kind: 'expense', amount_minor: 8000 });
  });
});
