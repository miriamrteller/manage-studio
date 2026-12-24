/* @ts-self-types="./savedSheets.d.ts" */
/**
 * Saved sheets (owner, 24 Dec 2026): every spreadsheet a studio uploads to an import is kept,
 * privately, so it can be imported again after a fix. Rules used by the app (the list and its
 * words) and by expire-scheduling-holds (the clean-up), so they live here once.
 * Tables and access: supabase/migrations/20261224123845_saved_import_sheets.sql.
 */
/** Private bucket, one folder per studio. Only the studio's admins can open it. */
export const SAVED_SHEETS_BUCKET = 'import-sheets';
/** A sheet is deleted this many days after it was last used (owner, 24 Dec 2026). */
export const SAVED_SHEET_KEEP_DAYS = 30;
/** Largest file kept (the bucket's limit). Anything smaller is kept, readable or not. */
export const SAVED_SHEET_MAX_BYTES = 25 * 1024 * 1024;
const DAY_MS = 24 * 60 * 60 * 1000;
/** When a sheet last used at this time is deleted. */
export function savedSheetDeletesAt(lastUsedAt) {
    return new Date(new Date(lastUsedAt).getTime() + SAVED_SHEET_KEEP_DAYS * DAY_MS);
}
/** Sheets last used before this time are due to be deleted. */
export function savedSheetCutoff(now = new Date()) {
    return new Date(now.getTime() - SAVED_SHEET_KEEP_DAYS * DAY_MS);
}
