#!/usr/bin/env node
/**
 * A workflow step made by others is named by its full commit (.claude/rules/pipeline.md): a
 * version name such as @v4 can be moved to other code, which would then run with our secrets.
 * Looks at the lines a change adds under .github/.
 *
 *   node scripts/ci/pinned-actions.mjs <base-ref> [--warn]
 */
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

/** The added `uses:` lines that don't name a commit, from a unified diff: [{ file, line, uses }]. */
export function unpinned(diff) {
  const out = [];
  let file = null;
  let line = 0;
  for (const l of diff.split('\n')) {
    let m;
    if ((m = l.match(/^\+\+\+ b\/(.+)$/))) file = m[1];
    else if ((m = l.match(/^@@ -\S+ \+(\d+)/))) line = Number(m[1]);
    else if (l.startsWith('+') && !l.startsWith('+++')) {
      const uses = l.match(/^\+\s*(?:-\s+)?(?:\{.*?)?["']?\buses["']?\s*:\s+["']?([^\s"'#,}]+)/)?.[1];
      if (uses && !uses.startsWith('./') && !/@[0-9a-f]{40}$/.test(uses) && !/^docker:.*@sha256:[0-9a-f]{64}$/.test(uses)) out.push({ file, line, uses });
      line += 1;
    }
  }
  return out;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const git = (...a) => execFileSync('git', a, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const from = git('merge-base', process.argv[2] || 'origin/main', 'HEAD').trim();
  const warnOnly = process.argv.includes('--warn');
  const bad = unpinned(git('diff', '-U0', from, '--', '.github'));
  for (const b of bad) console.log(`::${warnOnly ? 'warning' : 'error'} file=${b.file},line=${b.line}::${b.uses}: name its full commit, with the version beside it, as the other workflows do.`);
  if (!bad.length) console.log('Every new step names an exact commit.');
  process.exit(bad.length && !warnOnly ? 1 : 0);
}
