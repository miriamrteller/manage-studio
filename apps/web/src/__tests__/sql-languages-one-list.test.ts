/**
 * The database's languages come from one list (thread "Get the app ready for more languages").
 * SQL can't import packages/shared/src/i18n/languages.ts, so the database keeps its own copy in
 * two functions: is_language (every code in LANGUAGES) and is_legal_language (the codes with
 * legalApproved). This test checks the newest definition of each against LANGUAGES, and that
 * no migration after them writes the language codes by hand again (IN ('he', 'en'),
 * ARRAY['en', 'he'] ...): column checks and functions call the two functions instead.
 */
import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LANGUAGES } from '@shared/i18n/languages';

const MIGRATIONS = join(__dirname, '../../../../supabase/migrations');
const FILES = readdirSync(MIGRATIONS).filter((f) => f.endsWith('.sql')).sort();
/** The migration that moved every language check onto the two functions. */
const ONE_LIST_FROM = '20261225191335_languages_one_list.sql';

/** The codes in the newest definition of this SQL function. */
function codesIn(fn: string): string[] {
  for (const f of [...FILES].reverse()) {
    const sql = readFileSync(join(MIGRATIONS, f), 'utf8');
    const at = sql.search(new RegExp(`FUNCTION\\s+(public\\.)?${fn}\\s*\\(`, 'i'));
    if (at < 0) continue;
    const body = sql.slice(sql.indexOf('$$', at), sql.indexOf('$$', sql.indexOf('$$', at) + 2));
    const list = body.match(/ARRAY\s*\[([^\]]*)\]/i);
    expect(list, `${fn} in ${f} keeps its codes in one ARRAY[...]`).not.toBeNull();
    return [...list![1].matchAll(/'([a-z]+)'/g)].map((m) => m[1]).sort();
  }
  throw new Error(`${fn} not found in the migrations`);
}

describe('the database accepts the languages in LANGUAGES', () => {
  it('is_language lists every language code', () => {
    expect(codesIn('is_language')).toEqual(LANGUAGES.map((l) => l.code).sort());
  });

  it('is_legal_language lists the codes a lawyer has approved', () => {
    expect(codesIn('is_legal_language')).toEqual(LANGUAGES.filter((l) => l.legalApproved).map((l) => l.code).sort());
  });

  it('no later migration writes the language codes by hand', () => {
    expect(FILES).toContain(ONE_LIST_FROM);
    const codes = LANGUAGES.map((l) => l.code).join('|');
    const pair = new RegExp(`'(${codes})'(::text)?\\s*,\\s*'(${codes})'`, 'i');
    const offenders = FILES.filter((f) => f > ONE_LIST_FROM).flatMap((f) =>
      readFileSync(join(MIGRATIONS, f), 'utf8')
        .split('\n')
        // The two functions' own lists (SELECT p_code = ANY (ARRAY[...])) are the one place allowed.
        .filter((line) => !line.trim().startsWith('--') && !/p_code\s*=\s*ANY/i.test(line) && pair.test(line))
        .map((line) => `${f}: ${line.trim()}`),
    );
    expect(offenders, 'Use public.is_language(...) or public.is_legal_language(...) instead').toEqual([]);
  });
});
