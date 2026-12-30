import { supabase } from '@/lib/supabase';
import { fetchAllPages } from '../lib/pagedFetch';
import { DEFAULT_TAB_DATES, datesOfMapping, sameReading, type TabDates } from '@/features/import/sheetDates';
import type { BuildResult, RowKind } from './importRows';

/** An import that read this tab's dates another way, and is still there. */
export interface EarlierImport {
  id: string;
  fileName: string;
  sheetName: string | null;
  /** Its rows, and how many of them this tab doesn't have. */
  rows: number;
  notInTab: number;
  /** It read the day and month the other way round; if not, it only lacked dates with a month's name. */
  swapped: boolean;
}

/**
 * Rows of a tab that are in OpalSwift already with another date (owner, 30 Dec 2026). A row is told
 * apart by its date among other things, so reading a tab again in the other order would count its
 * money twice. Those rows are left out until the first import is undone; payments with a receipt
 * stay after an undo, so they are always left out.
 */
export interface OtherWay {
  imports: EarlierImport[];
  /** Fingerprints of the rows (as read now) that are in already. */
  leaveOut: ReadonlySet<string>;
  /** Of those, how many are payments kept by an undo because they have a receipt. */
  withReceipt: number;
}

/** A row an earlier import saved. */
export interface SavedRow {
  fingerprint: string;
  batchId: string;
  /** It became a payment with a receipt. */
  receipt: boolean;
  /** A waiting row the studio filled in: the money it became is a row of its own. */
  filledIn?: boolean;
}

export interface SavedBatch {
  id: string;
  file_name: string;
  sheet_name: string | null;
  undone_at: string | null;
  mapping: unknown;
}

export interface SavedImports {
  rows: SavedRow[];
  batches: SavedBatch[];
}

type Page<T> = { data: T[] | null; error: unknown; count: number | null };
const everyRow = <T>(page: (from: number, to: number) => PromiseLike<Page<T>>): Promise<T[]> =>
  fetchAllPages(async (n, size) => {
    const { data, error, count } = await page((n - 1) * size, n * size - 1);
    if (error) throw error;
    return { rows: data ?? [], totalCount: count ?? 0 };
  });

/** Everything the studio's money imports saved, as fingerprints: no names, amounts or dates. */
export async function readSavedImports(tenantId: string): Promise<SavedImports> {
  const [batches, income, expenses, waiting] = await Promise.all([
    everyRow((from, to) =>
      supabase
        .from('finance_import_batches')
        .select('id, file_name, sheet_name, undone_at, mapping', { count: 'exact' })
        .eq('tenant_id', tenantId)
        .order('id')
        .range(from, to),
    ),
    everyRow((from, to) =>
      supabase
        .from('imported_income')
        .select('fingerprint, batch_id, payment_id', { count: 'exact' })
        .eq('tenant_id', tenantId)
        .order('id')
        .range(from, to),
    ),
    everyRow((from, to) =>
      supabase
        .from('expenses')
        .select('import_fingerprint, import_batch_id', { count: 'exact' })
        .eq('tenant_id', tenantId)
        .not('import_fingerprint', 'is', null)
        .order('id')
        .range(from, to),
    ),
    everyRow((from, to) =>
      supabase
        .from('import_waiting_rows')
        .select('fingerprint, batch_id, outcome', { count: 'exact' })
        .eq('tenant_id', tenantId)
        .order('id')
        .range(from, to),
    ),
  ]);
  return {
    batches,
    rows: [
      ...income.map((r) => ({ fingerprint: r.fingerprint, batchId: r.batch_id, receipt: r.payment_id !== null })),
      ...expenses.flatMap((r) =>
        r.import_fingerprint && r.import_batch_id ? [{ fingerprint: r.import_fingerprint, batchId: r.import_batch_id, receipt: false }] : [],
      ),
      ...waiting.filter((r) => r.outcome !== 'left_out').map((r) => ({
        fingerprint: r.fingerprint,
        batchId: r.batch_id,
        receipt: false,
        filledIn: r.outcome !== null,
      })),
    ],
  };
}

/** How a tab's dates were read, for reading it that way again. `monthNames` off: before 30 Dec 2026. */
export interface Reading extends TabDates {
  monthNames: boolean;
}

/** This many rows with the same written date, amount and payer are the same rows. */
const NOT_CHANCE = 10;

/**
 * Pure: which rows are in already with another date. Each earlier import says how it read its
 * dates; the tab is read that way once more (`readAs`), and a row found there is this row. An import
 * read the same way as now is never looked at: a new payment that happens to mirror an old one
 * (3 April and 4 March) is a payment of its own. So an unrelated sheet isn't taken for this one,
 * half the rows have to be there, of the tab or of the import, or enough that it can't be chance.
 * One row alone says that little that it only counts as all there was in the same file, or as the
 * one payment an undo left of a bigger import.
 */
export function findOtherWay(
  now: BuildResult,
  readAs: (then: Reading) => BuildResult,
  saved: SavedImports,
  { fileName, dates }: { fileName: string; dates: TabDates },
): OtherWay {
  const byBatch = new Map<string, Set<string>>();
  const filledIn = new Map<string, number>();
  const undone = new Set(saved.batches.filter((b) => b.undone_at).map((b) => b.id));
  for (const r of saved.rows) {
    // After an undo only payments with a receipt are still money.
    if (undone.has(r.batchId) && !r.receipt) continue;
    if (r.filledIn) filledIn.set(r.batchId, (filledIn.get(r.batchId) ?? 0) + 1);
    byBatch.set(r.batchId, (byBatch.get(r.batchId) ?? new Set()).add(r.fingerprint));
  }

  const readings = new Map<string, string[]>();
  const imports: EarlierImport[] = [];
  const leaveOut = new Set<string>();
  const receipts = new Set<string>();
  for (const batch of saved.batches) {
    const here = byBatch.get(batch.id);
    if (!here) continue;
    const said = datesOfMapping(batch.mapping);
    if (said && sameReading(said, dates)) continue;
    const then: Reading = { ...(said ?? DEFAULT_TAB_DATES), monthNames: !!said };
    const key = JSON.stringify(then);
    const before = readings.get(key) ?? readAs(then).fingerprints;
    readings.set(key, before);

    const inIt = before.flatMap((f, i) => (here.has(f) ? [i] : []));
    const changed = inIt.filter((i) => before[i] !== now.fingerprints[i]);
    const rows = here.size - (filledIn.get(batch.id) ?? 0);
    const sameTab =
      inIt.length > 1
        ? inIt.length >= NOT_CHANCE || inIt.length * 2 >= Math.min(rows, before.length)
        : here.size === 1 && (batch.file_name === fileName || (undone.has(batch.id) && before.length > 1));
    if (changed.length === 0 || !sameTab) continue;
    for (const i of changed) (undone.has(batch.id) ? receipts : leaveOut).add(now.fingerprints[i]);
    if (!undone.has(batch.id)) {
      imports.push({
        id: batch.id,
        fileName: batch.file_name,
        sheetName: batch.sheet_name,
        rows,
        notInTab: Math.max(0, rows - inIt.length),
        swapped: !sameReading(then, dates),
      });
    }
  }
  return { imports, leaveOut: new Set([...leaveOut, ...receipts]), withReceipt: receipts.size };
}

/** Pure: the rows that go in. Those already in the other way round are left out, and not counted. */
export function withoutRows(built: BuildResult, leaveOut: ReadonlySet<string>): BuildResult {
  if (leaveOut.size === 0) return built;
  const rows = built.rows.filter((r) => !leaveOut.has(r.fingerprint));
  const total = (kind: RowKind) => {
    const of = rows.filter((r) => r.kind === kind);
    return { count: of.length, minor: of.reduce((sum, r) => sum + r.amount_minor, 0) };
  };
  return {
    ...built,
    rows,
    waiting: built.waiting.filter((r) => !leaveOut.has(r.fingerprint)),
    totals: { income: total('income'), expense: total('expense'), receipt: total('receipt') },
  };
}
