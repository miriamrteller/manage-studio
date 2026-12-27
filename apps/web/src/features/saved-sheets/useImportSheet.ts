import { useCallback, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useTenant } from '@/hooks/useTenant';
import { queryKeys } from '@/lib/queryKeys';
import type { UploadAttempt } from '@/lib/uploadLog';
import { useSaveSheet } from './useSaveSheet';
import { SavedSheetsService, type SavedSheet, type SavedSheetBatch, type SavedTabMappings } from './savedSheetsService';

/** Columns as both import pages hold them: the sheet's header and what it was matched to. */
interface MatchedColumn {
  header: string;
  field: string;
}

/** Fields that mean "not used": a newer guess may do better, so they never override one. */
const NOT_USED = new Set(['skip', 'extra']);

/**
 * Import again: put back how each column was matched last time. A column the studio left out
 * last time takes today's guess instead, so columns supported since then are picked up.
 */
export function applySavedMapping<C extends MatchedColumn>(
  columns: C[],
  saved: Record<string, unknown> | undefined,
  allowed: readonly string[],
): C[] {
  if (!saved) return columns;
  return columns.map((c) => {
    const field = saved[c.header];
    // A field this page no longer offers (a feature switched off) keeps today's guess.
    if (typeof field !== 'string' || NOT_USED.has(field) || !allowed.includes(field)) return c;
    return { ...c, field } as C;
  });
}

/** Column choices as saved with a sheet: header -> field. */
export function mappingOf(columns: MatchedColumn[]): Record<string, string> {
  return Object.fromEntries(columns.map((c) => [c.header, c.field]));
}

/**
 * Saved sheets on an import page (owner, 24 Dec 2026). Keeps a copy of each chosen file
 * before it is read, remembers how each tab was matched and what happened, and links the
 * upload log to the saved sheet. Nothing here ever blocks or slows the import.
 */
export function useImportSheet(kind: string) {
  const saveSheet = useSaveSheet();
  const queryClient = useQueryClient();
  const tenantId = useTenant()?.id;
  const sheetId = useRef<Promise<string | null>>(Promise.resolve(null));
  const lastMappings = useRef<SavedTabMappings>({});

  /** A file was chosen (or a saved sheet opened again). Call right after startUpload. */
  const fileChosen = useCallback(
    (file: File, attempt: UploadAttempt, saved?: SavedSheet) => {
      lastMappings.current = saved?.tab_mappings ?? {};
      sheetId.current = saved ? Promise.resolve(saved.id) : saveSheet(file, kind);
      void sheetId.current.then((id) => {
        if (id) attempt.set({ saved_sheet_id: id });
      });
    },
    [kind, saveSheet],
  );

  /** How this tab's columns were matched last time (header -> field), if it was imported before. */
  const savedColumns = useCallback(
    (tab: string) => lastMappings.current[tab]?.columns as Record<string, unknown> | undefined,
    [],
  );

  /** After an import, or a try that stopped. */
  const recordImport = useCallback(
    (use: { tab: string; columns: Record<string, string>; ok: boolean; added?: number; total?: number; batch?: SavedSheetBatch }) => {
      void sheetId.current.then(async (id) => {
        if (!id) return;
        try {
          await SavedSheetsService.recordUse(id, {
            tabMappings: { [use.tab]: { kind, columns: use.columns } },
            result: { ok: use.ok, added: use.added, total: use.total },
            batches: use.batch ? [{ ...use.batch, tab: use.tab }] : [],
          });
          lastMappings.current = { ...lastMappings.current, [use.tab]: { kind, columns: use.columns } };
          void queryClient.invalidateQueries({ queryKey: queryKeys.savedSheets(tenantId) });
        } catch (e) {
          console.warn('[saved-sheets] could not record the import', e);
        }
      });
    },
    [kind, queryClient, tenantId],
  );

  return { fileChosen, savedColumns, recordImport };
}
