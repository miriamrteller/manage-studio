import {
  cellText,
  findHeaderRow,
  guessColumns,
  headerNames,
  looksLikeClientList,
} from '@/features/finance-admin/import/importRows';
import { looksLikeTotals } from '@/features/finance-admin/import/totalsTab';
import type { SavedTabMappings } from '@/features/saved-sheets/savedSheetsService';
import type { SheetData } from '@/features/finance-admin/import/readSpreadsheet';

/** Where a tab of a sheet goes. 'skip' when the studio picks it, and at first for a tab that only holds totals. */
export type TabKind = 'clients' | 'money' | 'skip';

export interface SortedTab {
  name: string;
  /** Rows under the header with anything in them. */
  rows: number;
  kind: TabKind;
  /** It only adds up money that is on other tabs, so it starts left out; the studio can change it. */
  totals?: true;
}

/**
 * Every tab with something in it, each prefilled as clients or money from its columns: a tab with
 * names or emails and no dates or amounts is a client list; anything else is money (its own import
 * keeps every row, waiting under Still to do when a detail is missing). A tab of totals starts left
 * out, unless no other tab has the money it adds up.
 */
export function sortTabs(sheets: readonly SheetData[]): SortedTab[] {
  const tabs = sheets.flatMap((sheet): SortedTab[] => {
    const hRow = findHeaderRow(sheet.rows);
    const rows = sheet.rows.slice(hRow + 1).filter((r) => r.some((c) => cellText(c) !== '')).length;
    if (!sheet.rows.some((r) => r.some((c) => cellText(c) !== ''))) return [];
    const width = sheet.rows.reduce((w, r) => Math.max(w, r.length), 0);
    const columns = guessColumns(headerNames(sheet.rows[hRow] ?? [], width));
    if (looksLikeTotals(sheet, hRow, columns)) return [{ name: sheet.name, rows, kind: 'skip', totals: true }];
    return [{ name: sheet.name, rows, kind: looksLikeClientList(columns) ? 'clients' : 'money' }];
  });
  if (tabs.some((tab) => tab.kind === 'money')) return tabs;
  return tabs.map((tab) => (tab.totals ? { name: tab.name, rows: tab.rows, kind: 'money' } : tab));
}

/** Import again: each tab goes where it went last time; a tab not imported then keeps today's guess. */
export function sortedAsLastTime(tabs: readonly SortedTab[], last: SavedTabMappings | undefined): SortedTab[] {
  return tabs.map((tab) => {
    const kind = last?.[tab.name]?.kind;
    return kind === 'clients' || kind === 'money' ? { ...tab, kind } : tab;
  });
}

/** The tabs to import, clients first, so the people are there when their payments come in. */
export function tabsInOrder(tabs: readonly SortedTab[]): SortedTab[] {
  return [...tabs.filter((t) => t.kind === 'clients'), ...tabs.filter((t) => t.kind === 'money')];
}
