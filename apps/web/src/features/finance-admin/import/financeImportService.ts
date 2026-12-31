import { onlyDates } from '@/features/import/sheetDates';
import { supabase } from '@/lib/supabase';
import type { Json } from '@shared/database.types';
import type { ImportRow, RowKind, WaitingImportRow, WaitingNeed, WaitingDateReason } from './importRows';

export interface ImportResult {
  batch_id: string;
  income: number;
  expenses: number;
  receipts_matched: number;
  skipped: number;
  new_categories: number;
  /** Rows kept as "still to do" because they need a type, date or amount. */
  waiting?: number;
}

/** A money row from a sheet that is waiting for the studio to fill something in. */
export interface WaitingRow {
  id: string;
  batch_id: string;
  row_number: number | null;
  needs: WaitingNeed[];
  date_reason: WaitingDateReason | null;
  row_data: {
    kind?: RowKind;
    date?: string;
    amount_minor?: number;
    name?: string;
    receipt_book?: string;
    receipt_number?: string;
    category_name?: string;
  };
  cells: Array<{ label: string; value: string }>;
  created_at: string;
  file_name: string | null;
  sheet_name: string | null;
}

type BatchName = { file_name: string; sheet_name: string | null };

/** What the studio fills in for one waiting row. */
export interface WaitingFill {
  id: string;
  kind?: RowKind;
  date?: string;
  amount_minor?: number;
  category_name?: string;
  fingerprint?: string;
}

export interface ImportBatch {
  id: string;
  file_name: string;
  sheet_name: string | null;
  file_fingerprint: string | null;
  income_count: number;
  expense_count: number;
  receipts_matched_count: number;
  skipped_count: number;
  created_at: string;
  undone_at: string | null;
}

/** Imports and undoes studio spreadsheets (import_finance_rows / undo_finance_import). */
export const FinanceImportService = {
  async importRows(args: {
    fileName: string;
    sheetName: string | null;
    fileFingerprint: string;
    mapping: Record<string, string>;
    rows: ImportRow[];
    waiting?: WaitingImportRow[];
  }): Promise<ImportResult> {
    // One call, one transaction: never retried (a retry could double-count a timed-out import
    // if the fingerprints changed; they don't, but one clear failure is easier to read).
    // Only the rows and the file's fingerprint go (24 Dec 2026: an internet filter answered a
    // client save that also carried the file name, tab name and headings with its own page).
    // The name follows in its own small call; if that can't get through, nothing is lost.
    const { data, error } = await supabase.rpc('import_finance_rows', {
      p_file_name: '',
      p_sheet_name: '',
      p_file_fingerprint: args.fileFingerprint,
      p_mapping: {} as Json,
      p_rows: [...args.rows, ...(args.waiting ?? [])] as unknown as Json,
    });
    if (error) throw error;
    const result = data as unknown as ImportResult;
    if (result?.batch_id) {
      const name = (fileName: string, sheetName: string, mapping: Record<string, string>) =>
        supabase
          .rpc('name_finance_import_batch', {
            p_batch_id: result.batch_id,
            p_file_name: fileName,
            p_sheet_name: sheetName,
            p_mapping: mapping as Json,
          })
          .then(
            (res) => !res.error,
            () => false,
          );
      // How the dates were read has to arrive: without it the same money could be added again in
      // the other order. If the call with the names can't get through, it goes without them.
      const dates = onlyDates(args.mapping);
      if (!(await name(args.fileName, args.sheetName ?? '', args.mapping)) && dates) await name('', '', dates);
    }
    return result;
  },

  async undo(batchId: string): Promise<void> {
    const { error } = await supabase.rpc('undo_finance_import', { p_batch_id: batchId });
    if (error) throw error;
  },

  /** Rows still waiting for the studio, oldest import first. */
  async listWaiting(tenantId: string): Promise<WaitingRow[]> {
    const { data, error } = await supabase
      .from('import_waiting_rows')
      .select('id, batch_id, row_number, needs, date_reason, row_data, cells, created_at, finance_import_batches(file_name, sheet_name)')
      .eq('tenant_id', tenantId)
      .is('done_at', null)
      .order('created_at', { ascending: true })
      .order('row_number', { ascending: true })
      .limit(1000);
    if (error) throw error;
    return (data ?? []).map((r) => {
      const embedded = (r as unknown as { finance_import_batches?: BatchName | BatchName[] | null }).finance_import_batches;
      const batch = Array.isArray(embedded) ? embedded[0] : embedded;
      return {
        id: r.id,
        batch_id: r.batch_id,
        row_number: r.row_number,
        needs: r.needs as WaitingNeed[],
        date_reason: (r.date_reason ?? null) as WaitingDateReason | null,
        row_data: (r.row_data ?? {}) as WaitingRow['row_data'],
        cells: (Array.isArray(r.cells) ? r.cells : []) as WaitingRow['cells'],
        created_at: r.created_at,
        file_name: batch?.file_name ?? null,
        sheet_name: batch?.sheet_name ?? null,
      };
    });
  },

  /** Fills in waiting rows (one or several): each becomes income or an expense. */
  async completeWaiting(items: WaitingFill[]): Promise<void> {
    const { error } = await supabase.rpc('complete_import_waiting_rows', { p_items: items as unknown as Json });
    if (error) throw error;
  },

  /** Leaves waiting rows out: they count nowhere and stop waiting. */
  async leaveOutWaiting(ids: string[]): Promise<void> {
    const { error } = await supabase.rpc('leave_out_import_waiting_rows', { p_ids: ids });
    if (error) throw error;
  },

  async listBatches(tenantId: string): Promise<ImportBatch[]> {
    const { data, error } = await supabase
      .from('finance_import_batches')
      .select(
        'id, file_name, sheet_name, file_fingerprint, income_count, expense_count, receipts_matched_count, skipped_count, created_at, undone_at',
      )
      .eq('tenant_id', tenantId)
      .order('created_at', { ascending: false })
      .limit(50);
    if (error) throw error;
    return (data ?? []) as ImportBatch[];
  },
};
