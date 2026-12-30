import { supabase } from '@/lib/supabase';
import { fetchAllPages } from '../lib/pagedFetch';
import type { BuildResult, RowKind } from './importRows';

/**
 * Rows of a tab that are in OpalSwift already with the day and month the other way round (owner,
 * 30 Dec 2026). A row is told apart by its date among other things, so reading a tab again in the
 * other order would count its money twice. Those rows are left out until the first import is
 * undone; payments with a receipt stay after an undo, so they are always left out.
 */
export interface OtherWay {
  /** The imports that brought rows of this tab in the other way round, still there. */
  batchIds: string[];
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
}

export interface SavedBatch {
  id: string;
  file_name: string;
  sheet_name: string | null;
  undone_at: string | null;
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
        .select('id, file_name, sheet_name, undone_at', { count: 'exact' })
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
      ...waiting.filter((r) => r.outcome !== 'left_out').map((r) => ({ fingerprint: r.fingerprint, batchId: r.batch_id, receipt: false })),
    ],
  };
}

/**
 * Pure: which rows are in already the other way round. `others` is BuildResult.otherWay. A few
 * rows of an unrelated sheet can match by chance (the same person paying the same amount on
 * 3 April and on 4 March), so an import counts only when enough of its own rows match.
 */
export function findOtherWay(others: ReadonlyMap<string, string>, saved: SavedImports, tab: { fileName: string; sheetName: string | null }): OtherWay {
  const batches = new Map(saved.batches.map((b) => [b.id, b]));
  const size = new Map<string, number>();
  const hits = new Map<string, SavedRow[]>();
  for (const r of saved.rows) {
    const undone = batches.get(r.batchId)?.undone_at;
    // After an undo only payments with a receipt are still money.
    if (undone && !r.receipt) continue;
    size.set(r.batchId, (size.get(r.batchId) ?? 0) + 1);
    if (others.has(r.fingerprint)) hits.set(r.batchId, [...(hits.get(r.batchId) ?? []), r]);
  }

  const batchIds: string[] = [];
  const leaveOut = new Set<string>();
  let withReceipt = 0;
  for (const [id, rows] of hits) {
    const batch = batches.get(id);
    if (!batch) continue;
    const sameTab = batch.file_name === tab.fileName && (batch.sheet_name ?? null) === tab.sheetName;
    if (rows.length * 10 < (size.get(id) ?? 0) || (rows.length < 3 && !sameTab)) continue;
    if (batch.undone_at) withReceipt += rows.length;
    else batchIds.push(id);
    for (const r of rows) {
      const own = others.get(r.fingerprint);
      if (own) leaveOut.add(own);
    }
  }
  return { batchIds, leaveOut, withReceipt };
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
