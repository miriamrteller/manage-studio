#!/usr/bin/env node
/**
 * Warns (never fails) when a change deletes a test file or skips a test, so a bug's
 * permanent test is not dropped quietly to get another fix through (CLAUDE.md, "Bug loops").
 *
 *   node scripts/ci/removed-tests.mjs <base-ref>
 *
 * Prints a GitHub warning for each and asks for the reason in the PR description.
 */
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const TEST_FILE = /(\.test\.(ts|tsx|mjs|js)|\.spec\.(ts|tsx)|_test\.sql)$/;
const SKIP = /\b(?:it|test|describe)\s*\.\s*(?:skip|todo)\s*\(|\b(?:xit|xdescribe|xtest)\s*\(|\.skip\s*\(\s*\)|test\.fixme\s*\(/;

/** Code only: string contents are blanked, so a test's sample text is not taken for a skip. */
const withoutStrings = (code) => code.replace(/(['"`])(?:\\.|(?!\1).)*\1/g, '""');

/** From `git diff --name-status` and the unified diff, what to warn about. */
export function findRemovedTests(nameStatus, diff) {
  const deleted = nameStatus
    .split('\n')
    .map((l) => l.split('\t'))
    .filter(([s, f]) => s === 'D' && TEST_FILE.test(f ?? ''))
    .map(([, f]) => f);
  const skipped = [];
  let file = null;
  for (const line of diff.split('\n')) {
    const m = line.match(/^\+\+\+ b\/(.+)$/);
    if (m) file = TEST_FILE.test(m[1]) ? m[1] : null;
    else if (file && line.startsWith('+') && !line.startsWith('+++') && SKIP.test(withoutStrings(line.slice(1)))) skipped.push(`${file}: ${line.slice(1).trim()}`);
  }
  return { deleted, skipped };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const base = process.argv[2] || 'origin/main';
  const git = (...a) => execFileSync('git', a, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  let r;
  try {
    r = findRemovedTests(git('diff', '--name-status', `${base}...HEAD`), git('diff', '-U0', `${base}...HEAD`));
  } catch {
    console.log('Could not compare with the base; removed-test check skipped.');
    process.exit(0);
  }
  for (const f of r.deleted) console.log(`::warning file=${f}::Test file deleted. If it guards a past bug, say why in the PR description (CLAUDE.md, "Bug loops").`);
  for (const s of r.skipped) console.log(`::warning::Test skipped: ${s}. Say why in the PR description (CLAUDE.md, "Bug loops").`);
  if (!r.deleted.length && !r.skipped.length) console.log('No test deleted or skipped.');
}
