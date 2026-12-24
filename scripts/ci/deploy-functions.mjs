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
// The function list comes from edge-function-limit.mjs (one source of truth).

import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { repoFunctions } from './edge-function-limit.mjs';

/** Tries per function in the one-at-a-time pass. */
export const MAX_ATTEMPTS = 4;
/** Supabase's 502 says "Back off for at least 60 seconds"; never wait less. */
export const MIN_WAIT_SECONDS = 60;

/**
 * Seconds to wait before try number `attempt + 1`, after a failure whose output was `output`.
 * Uses the API's own `retry_after` when it gives one, never less than MIN_WAIT_SECONDS,
 * and backs off linearly (60, 120, 180 …) when the same function keeps failing.
 */
export function retryWaitSeconds(output, attempt) {
  const asked = [...String(output ?? '').matchAll(/"?retry[_-]after"?\s*[:=]\s*"?(\d+)/gi)]
    .map((m) => Number(m[1]))
    .filter((n) => Number.isFinite(n) && n > 0);
  const base = Math.max(MIN_WAIT_SECONDS, ...asked);
  return base * Math.max(1, attempt);
}

/** Runs the CLI, streams its output to the log, and resolves to { code, output }. */
function runCli(args) {
  return new Promise((resolve) => {
    const child = spawn('supabase', args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '';
    const keep = (chunk, stream) => {
      const text = chunk.toString();
      output = (output + text).slice(-20000);
      stream.write(text);
    };
    child.stdout.on('data', (c) => keep(c, process.stdout));
    child.stderr.on('data', (c) => keep(c, process.stderr));
    child.on('error', (e) => resolve({ code: 1, output: output + String(e) }));
    child.on('close', (code) => resolve({ code: code ?? 1, output }));
  });
}

const sleep = (seconds) => new Promise((r) => setTimeout(r, seconds * 1000));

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
    let done = false;
    for (let attempt = 1; attempt <= MAX_ATTEMPTS && !done; attempt++) {
      // eslint-disable-next-line no-await-in-loop
      const res = await run(['functions', 'deploy', name, ...common]);
      if (res.code === 0) {
        done = true;
      } else if (attempt < MAX_ATTEMPTS) {
        const seconds = retryWaitSeconds(res.output, attempt);
        log(`::warning::${name} failed (try ${attempt} of ${MAX_ATTEMPTS}); trying again in ${seconds}s.`);
        // eslint-disable-next-line no-await-in-loop
        await wait(seconds);
      }
    }
    if (!done) {
      failed.push(name);
      log(`::error::${name} did not deploy after ${MAX_ATTEMPTS} tries.`);
    }
  }
  return { ok: failed.length === 0, failed };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const ref = process.argv[2];
  if (!ref) {
    console.error('Usage: node scripts/ci/deploy-functions.mjs <project-ref>');
    process.exit(2);
  }
  const { ok, failed } = await deployAll({ ref, functions: repoFunctions() });
  if (!ok) {
    console.error(`Functions not deployed: ${failed.join(', ')}`);
    process.exit(1);
  }
  console.log('All Edge Functions deployed.');
}
