import { supabase } from '@/lib/supabase';
import type { Json } from '@shared/database.types';
import { SAVED_SHEETS_BUCKET } from '@shared/savedSheets';

/** How one tab of a sheet was read last time: what it held and how its columns were matched. */
export interface SavedTabMapping {
  /** clients, money, shoots, mixed, ... (free text, as the import guessed it). */
  kind?: string;
  columns?: Record<string, unknown>;
  /** How its dates were read (features/import/sheetDates.ts, TabDates). */
  dates?: unknown;
  [key: string]: unknown;
}

export type SavedTabMappings = Record<string, SavedTabMapping>;

/** What happened the last time the sheet was imported (or tried). */
export interface SavedSheetResult {
  ok: boolean;
  added?: number;
  skipped?: number;
  total?: number;
  [key: string]: unknown;
}

export interface SavedSheet {
  id: string;
  kind: string;
  file_name: string;
  file_path: string;
  size_bytes: number;
  content_type: string | null;
  tab_mappings: SavedTabMappings;
  last_result: SavedSheetResult | null;
  uploaded_at: string;
  replaced_at: string | null;
  last_import_at: string | null;
  last_used_at: string;
}

/** An import made from a sheet: clients = client_import_batches, money = finance_import_batches. */
export interface SavedSheetBatch {
  kind: 'clients' | 'money';
  batch_id: string;
  tab?: string;
}

const COLUMNS =
  'id, kind, file_name, file_path, size_bytes, content_type, tab_mappings, last_result, uploaded_at, replaced_at, last_import_at, last_used_at';

/** SHA-256 of the file, in hex: the same file uploaded again finds its saved copy. */
export async function fileFingerprint(file: Blob): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

async function upload(path: string, file: File): Promise<void> {
  const { error } = await supabase.storage
    .from(SAVED_SHEETS_BUCKET)
    .upload(path, file, { contentType: file.type || 'application/octet-stream', upsert: false });
  // Already there: the same file was saved before. Nothing to do.
  if (error && !/exists|duplicate/i.test(error.message)) throw error;
}

/**
 * Saved sheets (owner, 24 Dec 2026): every spreadsheet uploaded to an import is kept privately
 * for 30 days after it was last used. Rules: packages/shared/src/savedSheets.ts.
 */
export const SavedSheetsService = {
  async list(tenantId: string): Promise<SavedSheet[]> {
    const { data, error } = await supabase
      .from('import_sheets')
      .select(COLUMNS)
      .eq('tenant_id', tenantId)
      .order('last_used_at', { ascending: false });
    if (error) throw error;
    return (data ?? []) as unknown as SavedSheet[];
  },

  /** Keep a copy of a file the studio just chose. Returns the saved sheet's id. */
  async save(file: File, kind: string): Promise<{ id: string; existing: boolean }> {
    const { data, error } = await supabase.rpc('save_import_sheet', {
      p_kind: kind,
      p_file_name: file.name,
      p_size_bytes: file.size,
      p_fingerprint: await fileFingerprint(file),
      p_content_type: file.type || undefined,
    });
    if (error) throw error;
    const saved = data as { id: string; path: string; existing: boolean };
    try {
      await upload(saved.path, file);
    } catch (e) {
      // No file, no saved sheet: never leave a row that can't be opened.
      if (!saved.existing) await supabase.rpc('delete_import_sheet', { p_id: saved.id });
      throw e;
    }
    return { id: saved.id, existing: saved.existing };
  },

  /** Put a newer version in place of a saved sheet. Nothing already imported changes. */
  async replace(id: string, file: File): Promise<void> {
    const { data, error } = await supabase.rpc('replace_import_sheet', {
      p_id: id,
      p_file_name: file.name,
      p_size_bytes: file.size,
      p_fingerprint: await fileFingerprint(file),
      p_content_type: file.type || undefined,
    });
    if (error) throw error;
    const { path, old_path } = data as { path: string; old_path: string };
    await upload(path, file);
    // The old copy goes now; if this fails the hourly clean-up removes it.
    await supabase.storage.from(SAVED_SHEETS_BUCKET).remove([old_path]);
  },

  /** Remember how each tab was matched, what happened, and which imports it made. */
  async recordUse(
    id: string,
    use: { tabMappings?: SavedTabMappings; result?: SavedSheetResult; batches?: SavedSheetBatch[] },
  ): Promise<void> {
    const { error } = await supabase.rpc('record_import_sheet_use', {
      p_id: id,
      p_tab_mappings: (use.tabMappings ?? {}) as unknown as Json,
      p_result: (use.result ?? null) as unknown as Json,
      p_batches: (use.batches ?? []) as unknown as Json,
    });
    if (error) throw error;
  },

  /** The saved file, ready to import again. */
  async open(sheet: Pick<SavedSheet, 'file_path' | 'file_name' | 'content_type'>): Promise<File> {
    const { data, error } = await supabase.storage.from(SAVED_SHEETS_BUCKET).download(sheet.file_path);
    if (error || !data) throw error ?? new Error('missing_file');
    return new File([data], sheet.file_name, { type: sheet.content_type ?? data.type });
  },

  /** Delete a saved sheet. Clients and money already imported stay. */
  async remove(id: string): Promise<void> {
    const { data, error } = await supabase.rpc('delete_import_sheet', { p_id: id });
    if (error) throw error;
    // If this fails the hourly clean-up removes the file.
    await supabase.storage.from(SAVED_SHEETS_BUCKET).remove([data as string]);
  },
};
