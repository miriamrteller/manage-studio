import { cellText, normalise, parseAmount, parseMonth, type ColumnMapping } from './importRows';
import { readDate } from '@/features/import/sheetDates';
import type { SheetData } from './readSpreadsheet';

const TOTALS_NAME = /(^| )(totals?|sub ?totals?|summary|summaries|profit)( |$)|(^| )ה?(סיכום|סיכומים|סיכומי|סה"?כ|מאזן|רווח)( |$)|סך הכל/;
const RESULT_HEADER = /(^| )(profit|balance|net)( |$)|רווח|יתרה|מאזן/;
const INCOME_HEADER = /(^| )(income|revenue)( |$)|הכנסות/;
const EXPENSE_HEADER = /(^| )(expenses?|costs?)( |$)|הוצאות/;

/**
 * A tab that only holds totals ("Totals by month"): amounts and no dates, and either its name says
 * so, or it has one line per month or year with income and expenses, or the profit, side by side.
 * Importing it would count the same money twice (owner, 29 Dec 2026). Anything that could be a
 * real payment (a date, a receipt, an email, how it was paid, a type) is never taken for totals:
 * a list of rent by month still comes in.
 */
export function looksLikeTotals(sheet: SheetData, headerRow: number, columns: readonly ColumnMapping[]): boolean {
  const fields = new Set(columns.map((c) => c.field));
  if ((['date', 'kind', 'email', 'payment_method', 'receipt_book', 'receipt_number'] as const).some((f) => fields.has(f))) return false;
  const rows = sheet.rows.slice(headerRow + 1).filter((r) => r.some((c) => cellText(c) !== ''));
  // Only written dates: a big amount can look like Excel's day number.
  if (rows.some((r) => r.some((c) => typeof c === 'string' && readDate(c) !== null))) return false;
  if (!rows.some((r) => r.some((c) => parseAmount(c) !== null))) return false;
  if (TOTALS_NAME.test(normalise(sheet.name))) return true;

  if (fields.has('name')) return false;
  const headers = columns.map((c) => normalise(c.header));
  const sideBySide =
    headers.some((h) => RESULT_HEADER.test(h)) || (headers.some((h) => INCOME_HEADER.test(h)) && headers.some((h) => EXPENSE_HEADER.test(h)));
  const periods = rows.map((r) => cellText(r[0])).filter((p) => p !== '');
  const isPeriod = (p: string) => TOTALS_NAME.test(normalise(p)) || /^(19|20)\d{2}$/.test(p) || (!/^\d+$/.test(p) && parseMonth(p) !== null);
  return sideBySide && periods.length > 0 && periods.every(isPeriod) && new Set(periods).size === periods.length;
}
