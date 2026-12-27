/**
 * Saved sheets clean-up (owner, 24 Dec 2026), run by expire-scheduling-holds once an hour
 * (no new Edge Function):
 *   1. Sheets not used for 30 days (packages/shared/src/savedSheets.ts) are deleted.
 *   2. Files left with no sheet behind them are removed: a sheet deleted by the studio, by
 *      step 1, with a client or with the whole studio, or the old copy of a replaced sheet.
 */
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import { SAVED_SHEETS_BUCKET, savedSheetCutoff } from "../email-dist/savedSheets.js";

/** Minute past each hour when the clean-up runs (the caller runs every minute). */
export const SAVED_SHEETS_CLEANUP_MINUTE = 23;

export function savedSheetsCleanupDue(now: Date): boolean {
  return now.getUTCMinutes() === SAVED_SHEETS_CLEANUP_MINUTE;
}

/** Returns how many sheets and files went. */
export async function cleanUpSavedSheets(
  service: SupabaseClient,
  now = new Date(),
): Promise<{ sheets: number; files: number }> {
  const { data: expired, error } = await service
    .from("import_sheets")
    .delete()
    .lt("last_used_at", savedSheetCutoff(now).toISOString())
    .select("id");
  if (error) throw new Error(`delete expired sheets: ${error.message}`);

  let files = 0;
  const { data: orphans, error: orphanError } = await service.rpc("import_sheet_orphan_paths", { p_limit: 200 });
  if (orphanError) throw new Error(`find files to remove: ${orphanError.message}`);
  const paths = (orphans ?? []) as string[];
  if (paths.length) {
    const { error: removeError } = await service.storage.from(SAVED_SHEETS_BUCKET).remove(paths);
    if (removeError) throw new Error(`remove files: ${removeError.message}`);
    files = paths.length;
  }
  return { sheets: expired?.length ?? 0, files };
}
