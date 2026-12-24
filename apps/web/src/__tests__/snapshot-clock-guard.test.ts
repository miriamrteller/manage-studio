/**
 * Guard for the kind of bug behind #809: a snapshot test that renders something with today's
 * date passes on the day it is written and fails on every day after, for every PR and on main.
 *
 * Every test file that compares against a snapshot must pin the clock
 * (vi.useFakeTimers + vi.setSystemTime), so the snapshot is the same on any day.
 * A file whose snapshot can never hold a date can say so with the comment
 * `snapshot-clock-guard: no dates` and a short reason next to it.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const REPO = resolve(__dirname, '../../../..');
const ROOTS = ['apps/web/src', 'apps/marketing/src', 'packages/shared/src', 'supabase/functions', 'scripts'];
const SKIPPED_DIRS = new Set(['node_modules', 'dist', 'email-dist']);
const TEST_FILE = /\.test\.(ts|tsx|mts|js|mjs)$/;
const SNAPSHOT = /\.toMatch(File|Inline)?Snapshot\(/;
const PINNED = /setSystemTime\(/;
const OPT_OUT = 'snapshot-clock-guard: no dates';

function testFiles(dir: string): string[] {
  let entries: string[];
  try {
    entries = readdirSync(dir);
  } catch {
    return [];
  }
  return entries.flatMap((name) => {
    if (SKIPPED_DIRS.has(name)) return [];
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return testFiles(path);
    return TEST_FILE.test(name) ? [path] : [];
  });
}

describe('snapshot tests pin the clock', () => {
  it('every test file with a snapshot pins the date (or says it holds no dates)', () => {
    const files = ROOTS.flatMap((root) => testFiles(join(REPO, root)));
    expect(files.length).toBeGreaterThan(100);
    const unpinned = files
      .filter((file) => {
        const source = readFileSync(file, 'utf8');
        return SNAPSHOT.test(source) && !PINNED.test(source) && !source.includes(OPT_OUT);
      })
      .map((file) => relative(REPO, file));
    expect(unpinned, 'Pin the clock with vi.useFakeTimers + vi.setSystemTime in these snapshot tests').toEqual([]);
  });
});
