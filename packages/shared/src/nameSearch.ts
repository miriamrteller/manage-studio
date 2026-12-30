/**
 * Search by name (owner, 29 Dec 2026: "every filter needs to search by name"). The one rule for
 * every list that is searched in the browser: part of a name matches, in Hebrew and English,
 * with or without capitals, Hebrew vowel marks, accents or a final letter form. Every typed word
 * must be somewhere in the texts given (the client's name, the payer's, the project's...).
 */

const HEBREW_MARKS = /[\u0591-\u05C7]/g;
const COMBINING_MARKS = /\p{M}/gu;
const QUOTES = /['"`\u05F3\u05F4\u2018\u2019\u201C\u201D]/g;
/** Hebrew final letters (kaf, mem, nun, pe, tsadi) and the regular letter each is: \u05DA -> \u05DB and so on. */
const FINAL_LETTERS = /[\u05DA\u05DD\u05DF\u05E3\u05E5]/g;

/** Pure: a text as it is compared when searching. */
export function normaliseForSearch(text: string): string {
  return text
    .replace(HEBREW_MARKS, '')
    .normalize('NFKD')
    .replace(COMBINING_MARKS, '')
    .replace(QUOTES, '')
    .replace(FINAL_LETTERS, (c) => String.fromCharCode(c.charCodeAt(0) + 1))
    .toLocaleLowerCase()
    .replace(/[^\p{L}\p{N}@.+]+/gu, ' ')
    .trim();
}

/** Pure: the words typed, ready to compare. Nothing typed gives no words. */
export function searchWords(typed: string): string[] {
  return normaliseForSearch(typed).split(' ').filter(Boolean);
}

/** Pure: whether a row matches what was typed. Nothing typed matches every row. */
export function matchesSearch(typed: string, texts: ReadonlyArray<string | null | undefined>): boolean {
  const words = searchWords(typed);
  if (words.length === 0) return true;
  const text = normaliseForSearch(texts.filter(Boolean).join(' '));
  return words.every((w) => text.includes(w));
}

/**
 * Pure: for a search the database does (lists too long to fetch whole), one "contains" pattern
 * for each typed word, each to be required (`.ilike(column, pattern)` once per pattern). Only
 * spaces split words here, so the name is compared as it is saved.
 */
export function containsPatterns(typed: string): string[] {
  return typed
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => `%${w.replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
}

/**
 * Pure: the same, where a word may be in any of several columns: one PostgREST `or` filter for
 * each typed word (`.or(filter)` once per filter), every one required.
 */
export function containsAnyColumnFilters(typed: string, columns: readonly string[]): string[] {
  const quoted = (pattern: string) => `"${pattern.replace(/[\\"]/g, (c) => `\\${c}`)}"`;
  return containsPatterns(typed).map((pattern) => columns.map((col) => `${col}.ilike.${quoted(pattern)}`).join(','));
}
