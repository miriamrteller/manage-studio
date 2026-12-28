/**
 * Prevention for the 28 Dec 2026 bug "search froze after the first letter" (PR #1141).
 *
 * Why it wasn't caught: the clients search and the shared table search both had
 * `disabled={isSearching}`, fed by the list's loading flag. Each search starts a fetch, the
 * box locks, and a locked box loses the cursor. Unit tests rendered the boxes idle, so the
 * lock never showed.
 *
 * The kind of bug: any field people type into (text, search, email, number, textarea) that is
 * locked while data is LOADING. Loading happens because of what they type, so the field must
 * stay typeable and show busy instead (aria-busy). Locking a field while it SAVES (isPending)
 * is fine, and so is locking a tick box or file picker while loading.
 *
 * Run: pnpm -C apps/web test typing-fields-never-locked-while-loading
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = resolve(__dirname, '..');
const SKIPPED_DIRS = new Set(['node_modules', '__tests__', 'test']);

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return SKIPPED_DIRS.has(name) ? [] : sourceFiles(full);
    if (!name.endsWith('.tsx') || /\.test\.tsx$/.test(name)) return [];
    return [full];
  });
}

/** Opening tags of fields, across lines. */
const FIELD = /<(input|Input|textarea|Textarea)\b[\s\S]*?\/?>/g;
/** Types that aren't typed into. */
const NOT_TYPED = /\btype=["'](checkbox|radio|file|range|color|hidden|submit|button|reset)["']/;
/** A loading (reading) flag, as opposed to a saving one. */
const LOADING = /\b(is)?(Loading|Fetching|Searching|loading|fetching|searching)\b/;

describe('typing fields are never locked while data loads (search freeze, PR #1141)', () => {
  it('no text field is disabled by a loading flag', () => {
    const offenders: string[] = [];
    for (const file of sourceFiles(SRC)) {
      const code = readFileSync(file, 'utf8');
      for (const m of code.matchAll(FIELD)) {
        const tag = m[0];
        if (NOT_TYPED.test(tag)) continue;
        const disabled = /\bdisabled=\{([^}]*)\}/.exec(tag);
        if (disabled && LOADING.test(disabled[1])) {
          const line = code.slice(0, m.index).split('\n').length;
          offenders.push(`${relative(SRC, file)}:${line} disabled={${disabled[1]}}`);
        }
      }
    }
    expect(offenders, 'Keep the field typeable and use aria-busy instead').toEqual([]);
  });
});
