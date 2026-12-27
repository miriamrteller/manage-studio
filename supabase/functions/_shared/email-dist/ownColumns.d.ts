/**
 * The studio's own columns (owner, 24 Dec 2026): columns from its sheets OpalSwift has no place
 * for, kept under the studio's own names. The database keeps the same limits
 * (supabase/migrations/20261227200000_own_columns.sql), and decides there which names sound
 * private (own_column_looks_private).
 */
/** Longest column name kept. */
export declare const OWN_LABEL_MAX = 100;
/** Longest value kept in one column for one client. */
export declare const OWN_VALUE_MAX = 2000;
//# sourceMappingURL=ownColumns.d.ts.map