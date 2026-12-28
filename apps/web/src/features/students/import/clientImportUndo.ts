import { supabase } from '@/lib/supabase';
import type { ImportClient } from './clientImportRows';

/** What undoing a client import did. */
export interface UndoClientImportResult {
  removed: number;
  /** Clients kept: something happened with them since (a payment, a booking, a sign-in ...). */
  kept: number;
  shoots_removed: number;
  shoots_kept: number;
  already?: boolean;
}

/** A sheet row that joined a client the studio already had. */
export interface JoinedRow {
  id: string;
  how: 'matched' | 'chosen';
  created_at: string;
  /** The row as the sheet gave it (the import's own shape). */
  row_details: Partial<Omit<ImportClient, 'rowNumbers' | 'person_id'>>;
  batch: { file_name: string; sheet_name: string | null } | null;
}

/** Undo a client import, and "Separate them again" (owner, 24 Dec 2026). */
export const ClientImportUndoService = {
  async undo(batchId: string): Promise<UndoClientImportResult> {
    const { data, error } = await supabase.rpc('undo_client_import', { p_batch_id: batchId });
    if (error) throw error;
    return data as unknown as UndoClientImportResult;
  },

  async joinedRows(personId: string): Promise<JoinedRow[]> {
    const { data, error } = await supabase
      .from('client_import_joins')
      .select('id, how, created_at, row_details, batch:client_import_batches(file_name, sheet_name)')
      .eq('person_id', personId)
      .order('created_at', { ascending: false });
    if (error) throw error;
    return ((data ?? []) as unknown[]).map((raw) => {
      const r = raw as Omit<JoinedRow, 'batch'> & { batch: JoinedRow['batch'] | JoinedRow['batch'][] };
      return { ...r, batch: Array.isArray(r.batch) ? (r.batch[0] ?? null) : r.batch };
    });
  },

  /** "Not the same person": a new client from the row, with what it brought. Returns their id. */
  async separate(joinId: string): Promise<string> {
    const { data, error } = await supabase.rpc('separate_client_import_join', { p_join_id: joinId });
    if (error) throw error;
    return data as string;
  },

  /** "Yes, the same person": the row is no longer asked about. */
  async confirm(joinId: string): Promise<void> {
    const { error } = await supabase.from('client_import_joins').delete().eq('id', joinId);
    if (error) throw error;
  },
};
