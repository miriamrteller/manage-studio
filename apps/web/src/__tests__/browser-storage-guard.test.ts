/**
 * Issue #845: a browser that refuses storage (cookies blocked, some in-app browsers and
 * private modes) throws a SecurityError as soon as the page touches `localStorage` or
 * `sessionStorage`, even through `typeof localStorage`. One unguarded read on the first
 * screen stopped the whole app opening.
 *
 * So the app never touches browser storage directly. It uses `localStore` / `sessionStore`
 * from `@/lib/browserStorage`, which never throw. This test names every file that uses
 * `localStorage` or `sessionStorage` itself (comments don't count).
 *
 * Allowed: the helper itself, tests, and the demo set-up (which provides storage for the
 * marketing demo). Run: pnpm -C apps/web test browser-storage-guard
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = resolve(__dirname, '..');
const SKIPPED_DIRS = new Set(['node_modules', '__tests__', 'test', 'demo']);
const ALLOWED = new Set(['lib/browserStorage.ts']);

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return SKIPPED_DIRS.has(name) ? [] : sourceFiles(full);
    if (!/\.(ts|tsx)$/.test(name) || /\.test\.(ts|tsx)$/.test(name) || name.endsWith('.d.ts')) return [];
    return [full];
  });
}

/** Drops comments, so wording like "kept in localStorage" in a comment is fine. */
function withoutComments(code: string): string {
  return code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
}

const DIRECT = /\b(localStorage|sessionStorage)\b/;

describe('browser storage only through @/lib/browserStorage (#845)', () => {
  it('no app file touches localStorage or sessionStorage directly', () => {
    const offenders = sourceFiles(SRC)
      .map((file) => relative(SRC, file).split('\\').join('/'))
      .filter((rel) => !ALLOWED.has(rel))
      .filter((rel) => {
        const code = withoutComments(readFileSync(join(SRC, rel), 'utf8'));
        return code.split('\n').some((line) => DIRECT.test(line.replace(/'[^']*'|"[^"]*"/g, "''")));
      });
    expect(
      offenders,
      'Use localStore / sessionStore from @/lib/browserStorage: browsers that block storage throw on direct use',
    ).toEqual([]);
  });

  it('the check catches direct use', () => {
    const sample = "const lang = typeof localStorage !== 'undefined' && window.sessionStorage.getItem('x');";
    expect(DIRECT.test(withoutComments(sample))).toBe(true);
    expect(DIRECT.test(withoutComments('// kept in localStorage'))).toBe(false);
  });
});
