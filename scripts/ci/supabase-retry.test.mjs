// Bug: on 24 Dec 2026 releases stopped on a retryable 502 from api.supabase.com because a
// hand-written retry waited 30 s where Supabase asked for 60. Other hand-written retries of
// `supabase` waited 20 s and 6 s. This keeps one retry rule (supabase-retry.mjs) and fails
// when a workflow or script retries the Supabase CLI its own way.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { runWithRetry, MIN_WAIT_SECONDS } from './supabase-retry.mjs';

const BAD_GATEWAY = '{"status":502,"retryable":true,"retry_after":90}';

test('runWithRetry waits as Supabase asks and stops at the first success', async () => {
  const codes = [1, 1, 0];
  const waits = [];
  const res = await runWithRetry(['db', 'push'], {
    run: async () => ({ code: codes.shift(), output: BAD_GATEWAY }),
    wait: async (s) => waits.push(s),
    log: () => {},
  });
  assert.equal(res.code, 0);
  assert.deepEqual(waits, [90, 180]);
});

test('runWithRetry gives up after its tries, never waiting under the minimum', async () => {
  const waits = [];
  let calls = 0;
  const res = await runWithRetry(['db', 'push'], {
    attempts: 3,
    run: async () => (calls++, { code: 1, output: 'boom' }),
    wait: async (s) => waits.push(s),
    log: () => {},
  });
  assert.equal(res.code, 1);
  assert.equal(calls, 3);
  assert.ok(waits.every((s) => s >= MIN_WAIT_SECONDS));
});

const ROOT = new URL('../..', import.meta.url).pathname;

function files(dir, ext) {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (name === 'node_modules') return [];
    if (statSync(full).isDirectory()) return files(full, ext);
    return ext.test(name) ? [full] : [];
  });
}

test('workflows never retry a supabase command by hand', () => {
  const offenders = [];
  for (const file of files(join(ROOT, '.github/workflows'), /\.ya?ml$/)) {
    readFileSync(file, 'utf8')
      .split('\n')
      .forEach((line, i) => {
        if (/^\s*#/.test(line) || !/\bsupabase\s+[a-z]/.test(line)) return;
        // `|| true` (ignore a failure) is fine; `|| { sleep …; again }` is a hand-made retry.
        const handRetry = /\|\|\s*[{(]/.test(line) || /\bsleep\b/.test(line);
        if (handRetry) offenders.push(`${relative(ROOT, file)}:${i + 1}`);
      });
  }
  assert.deepEqual(offenders, [], 'Use node scripts/ci/supabase-retry.mjs <args> instead of a hand-written retry');
});

/** Scripts that start the CLI without the shared retry, and why that is fine. */
const NO_RETRY_NEEDED = new Map([
  ['scripts/ci/supabase-retry.mjs', 'the shared rule itself'],
  ['scripts/lib/psql-dev.mjs', 'local dev helper: tries different ways to start the CLI, not the same call again'],
]);

test('scripts that run the supabase CLI use the shared retry', () => {
  const offenders = files(join(ROOT, 'scripts'), /\.(mjs|js|ts)$/)
    .filter((f) => !/\.test\.(mjs|js|ts)$/.test(f))
    .map((f) => relative(ROOT, f))
    .filter((rel) => !NO_RETRY_NEEDED.has(rel))
    .filter((rel) => {
      const code = readFileSync(join(ROOT, rel), 'utf8');
      const startsCli = /spawn(?:Sync)?\(\s*['"]supabase['"]|exec(?:File)?Sync\(\s*['"`]supabase\b/.test(code);
      return startsCli && !/supabase-retry\.mjs/.test(code);
    });
  assert.deepEqual(offenders, [], 'Run the CLI through runWithRetry from scripts/ci/supabase-retry.mjs');
});
