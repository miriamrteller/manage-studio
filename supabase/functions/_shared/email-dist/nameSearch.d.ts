/**
 * Search by name (owner, 29 Dec 2026: "every filter needs to search by name"). The one rule for
 * every list that is searched in the browser: part of a name matches, in Hebrew and English,
 * with or without capitals, Hebrew vowel marks, accents or a final letter form. Every typed word
 * must be somewhere in the texts given (the client's name, the payer's, the project's...).
 */
/** Pure: a text as it is compared when searching. */
export declare function normaliseForSearch(text: string): string;
/** Pure: the words typed, ready to compare. Nothing typed gives no words. */
export declare function searchWords(typed: string): string[];
/** Pure: whether a row matches what was typed. Nothing typed matches every row. */
export declare function matchesSearch(typed: string, texts: ReadonlyArray<string | null | undefined>): boolean;
/**
 * Pure: for a search the database does (lists too long to fetch whole), one "contains" pattern
 * for each typed word, each to be required (`.ilike(column, pattern)` once per pattern). Only
 * spaces split words here, so the name is compared as it is saved.
 */
export declare function containsPatterns(typed: string): string[];
/**
 * Pure: the same, where a word may be in any of several columns: one PostgREST `or` filter for
 * each typed word (`.or(filter)` once per filter), every one required.
 */
export declare function containsAnyColumnFilters(typed: string, columns: readonly string[]): string[];
//# sourceMappingURL=nameSearch.d.ts.map