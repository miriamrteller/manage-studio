/**
 * Saved sheets (owner, 24 Dec 2026): every spreadsheet a studio uploads to an import is kept,
 * privately, so it can be imported again after a fix. Rules used by the app (the list and its
 * words) and by expire-scheduling-holds (the clean-up), so they live here once.
 * Tables and access: supabase/migrations/20261224111100_saved_import_sheets.sql.
 */
/** Private bucket, one folder per studio. Only the studio's admins can open it. */
export declare const SAVED_SHEETS_BUCKET = "import-sheets";
/** A sheet is deleted this many days after it was last used (owner, 24 Dec 2026). */
export declare const SAVED_SHEET_KEEP_DAYS = 30;
/** Largest file kept (the bucket's limit). Anything smaller is kept, readable or not. */
export declare const SAVED_SHEET_MAX_BYTES: number;
/** When a sheet last used at this time is deleted. */
export declare function savedSheetDeletesAt(lastUsedAt: string | Date): Date;
/** Sheets last used before this time are due to be deleted. */
export declare function savedSheetCutoff(now?: Date): Date;
//# sourceMappingURL=savedSheets.d.ts.map