/**
 * New code must not assume OpalSwift has only Hebrew and English. Direction, locale, names and
 * fallbacks come from the language list (packages/shared/src/i18n/languages.ts); see
 * docs/architecture/ADDING-A-LANGUAGE.md.
 *
 * The code from before the language list still has such lines. two-languages-baseline.json
 * counts them per file. This test fails when a file has more than its number, and names the
 * lines. When you remove some, lower the file's number (or delete its entry) so they can't
 * come back. A few numbers are set ahead for lines that open launch PRs add (platform billing,
 * trial, set-up offer and renewal emails), so those PRs don't fail. Run: pnpm -C apps/web test two-languages-guard
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import baseline from './two-languages-baseline.json';

const REPO = resolve(__dirname, '../../../..');
const SOURCE_ROOTS = ['apps/web/src', 'apps/marketing/src', 'packages/shared/src', 'supabase/functions'];
const SKIPPED_DIRS = new Set(['node_modules', 'email-dist', '__tests__', 'dist']);
/** The language list itself is where these rules live. */
const HOME = 'packages/shared/src/i18n/languages.ts';

const COMMENT = /^\s*(\/\/|\/\*|\*)/;

/** Ways code assumes exactly two languages. */
const TWO_LANGUAGE_PATTERNS: { name: string; pattern: RegExp }[] = [
  { name: "compares with 'he' or 'en'", pattern: /[!=]==?\s*['"](he|en)['"]|['"](he|en)['"]\s*[!=]==?/g },
  { name: "lists 'en' | 'he'", pattern: /['"](en|he)['"]\s*\|\s*['"](he|en)['"]/g },
  { name: "lists ['en', 'he']", pattern: /\[\s*['"](en|he)['"]\s*,\s*['"](he|en)['"]\s*\]/g },
  { name: 'swaps Hebrew and English', pattern: /\botherLanguage\(/g },
  { name: 'reads a Hebrew-only column (name_he)', pattern: /\b[a-z][a-z0-9_]*_he\b/g },
];

function sourceFiles(dir: string): string[] {
  let entries: string[];
  try {
    entries = readdirSync(join(REPO, dir));
  } catch {
    return [];
  }
  return entries.flatMap((name) => {
    const path = join(dir, name);
    if (statSync(join(REPO, path)).isDirectory()) return SKIPPED_DIRS.has(name) ? [] : sourceFiles(path);
    const isSource =
      /\.(ts|tsx)$/.test(name) &&
      !/\.(d|test)\.tsx?$/.test(name) &&
      !name.endsWith('generated.ts') &&
      name !== 'database.types.ts';
    return isSource ? [path] : [];
  });
}

/** Every line, per file, that assumes two languages. */
function twoLanguageLines(text: string): string[] {
  return text.split('\n').flatMap((line, index) => {
    if (COMMENT.test(line)) return [];
    const hits = TWO_LANGUAGE_PATTERNS.reduce((count, { pattern }) => count + (line.match(pattern)?.length ?? 0), 0);
    return Array.from({ length: hits }, () => `${index + 1}: ${line.trim()}`);
  });
}

const FOUND = new Map(
  SOURCE_ROOTS.flatMap(sourceFiles)
    .filter((path) => path !== HOME)
    .map((path) => [path, twoLanguageLines(readFileSync(join(REPO, path), 'utf8'))] as const)
    .filter(([, lines]) => lines.length > 0),
);

const ALLOWED = baseline as Record<string, number>;

describe('no new code assumes only Hebrew and English', () => {
  it('finds the patterns it looks for', () => {
    expect(twoLanguageLines(`if (language === 'he') dir = 'rtl'`)).toHaveLength(1);
    expect(twoLanguageLines(`type L = 'en' | 'he'`)).toHaveLength(1);
    expect(twoLanguageLines(`setLanguage(otherLanguage(language))`)).toHaveLength(1);
    expect(twoLanguageLines(`const title = form.title_he ?? form.title_en`)).toHaveLength(1);
    expect(twoLanguageLines(`// language === 'he' in a comment is fine`)).toHaveLength(0);
    expect(twoLanguageLines(`dir = directionOf(language)`)).toHaveLength(0);
  });

  it('no file has more such lines than before the language list', () => {
    const grown = [...FOUND].flatMap(([path, lines]) =>
      lines.length > (ALLOWED[path] ?? 0)
        ? [`${path} has ${lines.length} (allowed ${ALLOWED[path] ?? 0}):\n  ${lines.join('\n  ')}`]
        : [],
    );
    expect(grown, 'Use the language list (languages.ts) instead. See docs/architecture/ADDING-A-LANGUAGE.md').toEqual([]);
  });
});
