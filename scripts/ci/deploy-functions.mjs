#!/usr/bin/env node
// Deploys every Edge Function to a hosted project, and keeps going through
// Supabase's short API outages on its own.
//
//   SUPABASE_ACCESS_TOKEN=… node scripts/ci/deploy-functions.mjs <project-ref>
//
// Why: on 24 Dec 2026 two releases in a row (runs 51576827800, 51579821579)
// stopped at "Deploy all Edge Functions" with a 502 from api.supabase.com.
// Supabase's answer said `"retryable":true,"retry_after":60` ("Back off for at
// least 60 seconds"), but the old step retried once, after 30 seconds, and from
// the start: all 99 functions again, which gave the busy API another three
// minutes in which to fail. Each time the release stopped and someone had to
// re-run it by hand, with the web app left behind the database.
//
// What it does now:
//   1. One bulk deploy, as before (fast: the CLI uploads in parallel).
//   2. If that fails, every function again, one at a time, so one 502 costs one
//      function, not the whole deploy. A deploy is idempotent, so redeploying a
//      function that already went out is harmless.
//   3. A function that fails waits as long as Supabase asks (`retry_after`, at
//      least 60 s, longer each time), then tries again, up to MAX_ATTEMPTS.
// Only if a function still fails after all that does the step fail.
//
// The function list comes from edge-function-limit.mjs, and the retry rule from
// supabase-retry.mjs (one source of truth for each).

import { fileURLToPath } from 'node:url';
import { repoFunctions } from './edge-function-limit.mjs';
import { MAX_ATTEMPTS, MIN_WAIT_SECONDS, retryWaitSeconds, runCli, runWithRetry, sleep } from './supabase-retry.mjs';
import { writeFileSync } from 'node:fs';
import { CODE_INDEX_FILE, buildCodeIndexSource } from '../build-code-index.mjs';

// The retry rule lives in supabase-retry.mjs; re-exported for the tests and callers.
export { MAX_ATTEMPTS, MIN_WAIT_SECONDS, retryWaitSeconds };

/**
 * The deploy plan, with the CLI, the clock and the log passed in so tests can drive it.
 * Resolves to { ok, failed } where failed lists functions that never went out.
 */
export async function deployAll({ ref, functions, run = runCli, wait = sleep, log = console.log }) {
  const common = ['--use-api', '--project-ref', ref, '--yes'];

  const bulk = await run(['functions', 'deploy', ...common]);
  if (bulk.code === 0) return { ok: true, failed: [] };

  const firstWait = retryWaitSeconds(bulk.output, 1);
  log(`::warning::Bulk functions deploy failed; waiting ${firstWait}s as Supabase asks, then deploying the ${functions.length} functions one at a time.`);
  await wait(firstWait);

  const failed = [];
  for (const name of functions) {
    // eslint-disable-next-line no-await-in-loop
    const res = await runWithRetry(['functions', 'deploy', name, ...common], { label: name, run, wait, log });
    if (res.code !== 0) failed.push(name);
  }
  return { ok: failed.length === 0, failed };
}

/**
 * Ask OpalSwift's code index, built from the code this release deploys (owner yes, 31 Dec 2026).
 * The file in git is empty. If building fails, the release still goes out: Ask OpalSwift then
 * just doesn't look further than the guides, and the warning says so.
 */
export async function buildCodeIndexForRelease({ build = buildCodeIndexSource, write = writeFileSync, log = console.log } = {}) {
  try {
    const source = build();
    write(CODE_INDEX_FILE, source);
    log(`Ask OpalSwift code index built (${source.length} bytes).`);
    return true;
  } catch (err) {
    log(`::warning::Ask OpalSwift code index not built, so it won't look further than the guides: ${err instanceof Error ? err.message : err}`);
    return false;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const ref = process.argv[2];
  if (!ref) {
    console.error('Usage: node scripts/ci/deploy-functions.mjs <project-ref>');
    process.exit(2);
  }
  await buildCodeIndexForRelease();
  const { ok, failed } = await deployAll({ ref, functions: repoFunctions() });
  if (!ok) {
    console.error(`Functions not deployed: ${failed.join(', ')}`);
    process.exit(1);
  }
  console.log('All Edge Functions deployed.');
}
