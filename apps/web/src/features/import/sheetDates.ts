import type { Cell } from '@/features/finance-admin/import/readSpreadsheet';

/**
 * How dates in a studio's sheet are read (owner, 30 Dec 2026: "we're getting muddled with US vs
 * Israeli dates"). Numbers such as 03/04/2026 say nothing about their order, so the tab has one
 * answer for all of them: day first unless the studio says month first. Every import reads dates
 * here and nowhere else (sheet-dates.test.ts guards it).
 */
export type DateOrder = 'day' | 'month';

export const DEFAULT_DATE_ORDER: DateOrder = 'day';
export const otherOrder = (order: DateOrder): DateOrder => (order === 'day' ? 'month' : 'day');

/** The studio's answers for one tab, kept with the saved sheet for Import again. */
export interface TabDates {
  order: DateOrder;
  /** Headings of the columns whose dates the spreadsheet itself turned round, and are turned back. */
  turnBack: string[];
}

export const DEFAULT_TAB_DATES: TabDates = { order: DEFAULT_DATE_ORDER, turnBack: [] };

/** Pure: the same answers. */
export const sameReading = (a: TabDates, b: TabDates): boolean =>
  a.order === b.order && a.turnBack.length === b.turnBack.length && a.turnBack.every((h) => b.turnBack.includes(h));

/** Beside the column matches an import saves: how the tab's dates were read. No heading starts like this. */
export const DATES_IN_MAPPING = '#dates';
export const datesForMapping = (dates: TabDates): Record<string, string> => ({ [DATES_IN_MAPPING]: JSON.stringify(dates) });

/** How an earlier import read its dates, or null for one that didn't say (before 30 Dec 2026: day first, already filled in). */
export function datesOfMapping(mapping: unknown): TabDates | null {
  const kept = (mapping as Record<string, unknown> | null | undefined)?.[DATES_IN_MAPPING];
  try {
    return readTabDates(typeof kept === 'string' ? JSON.parse(kept) : null);
  } catch {
    return null;
  }
}

/**
 * Only how the dates were read, with no heading in it: what is sent when the call with the file name
 * and headings can't get through a studio's internet filter. A column turned back is just counted.
 */
export function onlyDates(mapping: Record<string, string>): Record<string, string> | null {
  const dates = datesOfMapping(mapping);
  return dates && datesForMapping({ order: dates.order, turnBack: dates.turnBack.map((_, i) => String(i + 1)) });
}

export function readTabDates(value: unknown): TabDates | null {
  if (typeof value !== 'object' || value === null) return null;
  const { order, turnBack } = value as Record<string, unknown>;
  if (order !== 'day' && order !== 'month') return null;
  return { order, turnBack: Array.isArray(turnBack) ? turnBack.filter((h) => typeof h === 'string') : [] };
}

// ── one cell ─────────────────────────────────────────────────────────────────

const MONTHS: Record<string, number> = {
  jan: 1, january: 1, ינואר: 1, feb: 2, february: 2, פברואר: 2, mar: 3, march: 3, מרץ: 3, מרס: 3, מארס: 3,
  apr: 4, april: 4, אפריל: 4, may: 5, מאי: 5, jun: 6, june: 6, יוני: 6, jul: 7, july: 7, יולי: 7,
  aug: 8, august: 8, אוגוסט: 8, sep: 9, sept: 9, september: 9, ספטמבר: 9, oct: 10, october: 10, אוקטובר: 10,
  nov: 11, november: 11, נובמבר: 11, dec: 12, december: 12, דצמבר: 12,
};

/** The number of a month's name, English or Hebrew, or null. */
export function monthNumber(name: string): number | null {
  return MONTHS[name] ?? MONTHS[name.slice(0, 3)] ?? null;
}

const pad = (n: number) => String(n).padStart(2, '0');

function validYmd(y: number, m: number, d: number): string | null {
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  if (new Date(Date.UTC(y, m - 1, d)).getUTCMonth() !== m - 1) return null;
  return `${y}-${pad(m)}-${pad(d)}`;
}

function fullYear(text: string): number {
  const y = Number(text);
  if (text.length !== 2) return y;
  return y + (y < 70 ? 2000 : 1900);
}

function dateText(cell: Cell | undefined): string {
  return typeof cell === 'string' ? cell.replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').replace(/\u00a0/g, ' ').trim() : '';
}

/** A date typed as three numbers with the year last: "03/04/2026", "3.4.26". */
interface Written {
  text: string;
  first: number;
  second: number;
  year: number;
}

/** The only written dates that were read before 30 Dec 2026: no spaces and no hidden direction marks. */
const PLAIN = /^\s*\d{1,2}[-/.]\d{1,2}[-/.]\d/;

function written(cell: Cell | undefined): Written | null {
  const m = dateText(cell).match(/^((\d{1,2})\s*[-/.]\s*(\d{1,2})\s*[-/.]\s*(\d{4}|\d{2}))(?![\d:])/);
  return m ? { text: m[1], first: Number(m[2]), second: Number(m[3]), year: fullYear(m[4]) } : null;
}

function inOrder(w: Written, order: DateOrder): string | null {
  return order === 'day' ? validYmd(w.year, w.second, w.first) : validYmd(w.year, w.first, w.second);
}

/** A date the spreadsheet itself keeps as a date: read from the file as YYYY-MM-DD or a day number. */
function spreadsheetDate(cell: Cell | undefined): string | null {
  if (typeof cell === 'number') {
    if (cell < 20000 || cell > 80000) return null;
    return new Date(Date.UTC(1899, 11, 30) + Math.floor(cell) * 86400000).toISOString().slice(0, 10);
  }
  const m = dateText(cell).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? validYmd(Number(m[1]), Number(m[2]), Number(m[3])) : null;
}

/** "3 April 2026", "Fri, 3 Apr 26", "April 3, 2026", "3 באפריל 2026": the month's name settles the order. */
function namedDate(text: string): string | null {
  const s = text.toLowerCase().replace(/[-/.,]+/g, ' ').replace(/\s+/g, ' ').trim();
  const month = (name: string) => MONTHS[name] ?? (/^[בל]/.test(name) ? MONTHS[name.slice(1)] : undefined);
  const lead = String.raw`^(?:יום )?(?:\p{L}+'? )?`;
  let m = s.match(new RegExp(String.raw`${lead}ה?(\d{1,2})(?:st|nd|rd|th)? (?:of )?(\p{L}+) (\d{4}(?!\d)|\d{2}$)`, 'u'));
  if (m) {
    const mo = month(m[2]);
    return mo ? validYmd(fullYear(m[3]), mo, Number(m[1])) : null;
  }
  m = s.match(new RegExp(String.raw`${lead}(\p{L}+) (\d{1,2})(?:st|nd|rd|th)? (\d{4})(?!\d)`, 'u'));
  const mo = m && month(m[1]);
  return m && mo ? validYmd(Number(m[3]), mo, Number(m[2])) : null;
}

/** Whether an earlier import may have read this cell as another date: a day over 12 settles it. */
export function mayReadOtherwise(cell: Cell | undefined): boolean {
  const w = written(cell);
  if (w) return !PLAIN.test(String(cell)) || (!!inOrder(w, 'day') && !!inOrder(w, 'month') && w.first !== w.second);
  const kept = spreadsheetDate(cell);
  return kept ? ![null, kept].includes(turnedRound(kept)) : namedDate(dateText(cell)) !== null;
}

/** Day and month changed places: 4 March for 3 April. Null when that isn't a date. */
export function turnedRound(iso: string): string | null {
  const [y, m, d] = iso.split('-').map(Number);
  return validYmd(y, d, m);
}

/**
 * A cell as YYYY-MM-DD, or null. `order` is the tab's answer. A date that only fits the other
 * order ("04/25/2026" in a day-first tab) is still the one date it can be, and the tab asks about
 * it (SheetDates.misfits). `turnBack` only touches dates the spreadsheet keeps as dates.
 * `names` off reads as imports did before 30 Dec 2026, which knew no month names and only plain numbers (otherWay.ts).
 */
export function readDate(cell: Cell | undefined, order: DateOrder = DEFAULT_DATE_ORDER, turnBack = false, names = true): string | null {
  const kept = spreadsheetDate(cell);
  if (kept) return turnBack ? (turnedRound(kept) ?? kept) : kept;
  const w = written(cell);
  if (w) return names || PLAIN.test(String(cell)) ? (inOrder(w, order) ?? inOrder(w, otherOrder(order))) : null;
  const text = dateText(cell);
  const iso = text.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  return iso ? validYmd(Number(iso[1]), Number(iso[2]), Number(iso[3])) : names ? namedDate(text) : null;
}

// ── a whole tab ──────────────────────────────────────────────────────────────

/** What a tab's date columns hold, for the question above its import. */
export interface SheetDates {
  /** A written date to show how it is read; one that both orders can read when there is one. */
  example: { text: string; date: string } | null;
  /** Dates that only fit the other order. */
  misfits: { count: number; text: string; date: string } | null;
  /**
   * Dates the spreadsheet probably turned round before the file got here: a spreadsheet set to the
   * other country's dates takes a typed 03/04 for its own 4 March and leaves 25/04 as text.
   */
  turned: { count: number; columns: ReadonlySet<number>; kept: string; typed: string } | null;
  /** The first date the spreadsheet keeps as a date, when nothing in the tab is written out. */
  spreadsheetDate: string | null;
}

/** `turnedBack`: columns the studio already said were turned round, whatever they look like now. */
export function lookAtDates(
  rows: Cell[][],
  headerRow: number,
  columns: readonly number[],
  order: DateOrder,
  turnedBack: ReadonlySet<number> = new Set(),
): SheetDates {
  const other = otherOrder(order);
  const both: SheetDates['example'][] = [];
  const only: SheetDates['example'][] = [];
  const misfits: Array<{ text: string; date: string }> = [];
  const turnedColumns = new Set<number>();
  const turned: string[] = [];
  let first: string | null = null;

  for (const col of columns) {
    const kept: string[] = [];
    let fitsOrderOnly = 0;
    let asks = 0;
    for (const row of rows.slice(headerRow + 1)) {
      const cell = row[col];
      const date = spreadsheetDate(cell);
      if (date) {
        kept.push(date);
        continue;
      }
      const w = written(cell);
      if (!w) continue;
      const read = inOrder(w, order);
      const otherwise = inOrder(w, other);
      if (read && otherwise) {
        both.push({ text: w.text, date: read });
        if (read !== otherwise) asks++;
      } else if (read) {
        only.push({ text: w.text, date: read });
        fitsOrderOnly++;
      } else if (otherwise) {
        misfits.push({ text: w.text, date: otherwise });
        asks++;
      }
    }
    first ??= kept[0] ?? null;
    const swapped = kept.filter((d) => ![null, d].includes(turnedRound(d)));
    const looksTurned = fitsOrderOnly > 0 && asks === 0 && kept.every((d) => turnedRound(d) !== null);
    if (swapped.length > 0 && (looksTurned || turnedBack.has(col))) {
      turnedColumns.add(col);
      turned.push(...swapped);
    }
  }

  const example = both.find((e) => e && turnedRound(e.date) !== e.date) ?? only[0] ?? both[0] ?? misfits[0] ?? null;
  return {
    example,
    misfits: misfits.length ? { count: misfits.length, ...misfits[0] } : null,
    turned: turned.length ? { count: turned.length, columns: turnedColumns, kept: turned[0], typed: turnedRound(turned[0]) ?? turned[0] } : null,
    spreadsheetDate: example ? null : first,
  };
}
