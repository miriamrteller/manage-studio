#!/usr/bin/env node
// The one rule for retrying a Supabase CLI command, used by every script and workflow
// that talks to Supabase's API:
//
//   node scripts/ci/supabase-retry.mjs <supabase args…>      e.g.  db push --db-url "$DB_URL" --yes
//
// Why: on 24 Dec 2026 two releases stopped on a 502 from api.supabase.com that said
// `"retryable":true,"retry_after":60`, because our hand-written retry waited 30 s. Other
// hand-written retries waited 20 s or 6 s. A guess at the wait is the bug: always wait as
// long as Supabase asks (`retry_after`), never less than MIN_WAIT_SECONDS, longer each time.
// supabase-retry.test.mjs keeps hand-written retries of `supabase` out of workflows and scripts.

import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

/** Tries in all, including the first. */
export const MAX_ATTEMPTS = 4;
/** Supabase's 502 says "Back off for at least 60 seconds"; never wait less. */
export const MIN_WAIT_SECONDS = 60;

/**
 * Seconds to wait before try number `attempt + 1`, after a failure whose output was `output`.
 * Uses the API's own `retry_after` when it gives one, never less than MIN_WAIT_SECONDS,
 * and backs off linearly (60, 120, 180 …) when the same command keeps failing.
 */
export function retryWaitSeconds(output, attempt) {
  const asked = [...String(output ?? '').matchAll(/"?retry[_-]after"?\s*[:=]\s*"?(\d+)/gi)]
    .map((m) => Number(m[1]))
    .filter((n) => Number.isFinite(n) && n > 0);
  const base = Math.max(MIN_WAIT_SECONDS, ...asked);
  return base * Math.max(1, attempt);
}

/** Runs the CLI, streams its output to the log, and resolves to { code, output }. */
export function runCli(args) {
  return new Promise((resolve) => {
    const child = spawn('supabase', args, {
      stdio: ['ignore', 'pipe', 'pipe'],
      // Windows installs the CLI as a .cmd shim, which only a shell can start.
      shell: process.platform === 'win32',
    });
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

/** Like runCli, but keeps the output to itself (for commands whose output may hold a URL). */
export function runCliQuiet(args) {
  return new Promise((resolve) => {
    const child = spawn('supabase', args, { stdio: ['ignore', 'pipe', 'pipe'], shell: process.platform === 'win32' });
    let output = '';
    const keep = (chunk) => { output = (output + chunk.toString()).slice(-200000); };
    child.stdout.on('data', keep);
    child.stderr.on('data', keep);
    child.on('error', (e) => resolve({ code: 1, output: output + String(e) }));
    child.on('close', (code) => resolve({ code: code ?? 1, output }));
  });
}

export const sleep = (seconds) => new Promise((r) => setTimeout(r, seconds * 1000));

/**
 * Runs `supabase <args>` up to `attempts` times, waiting as Supabase asks between tries.
 * The CLI, the clock and the log are passed in so tests can drive it. Resolves to the last { code, output }.
 */
export async function runWithRetry(
  args,
  { attempts = MAX_ATTEMPTS, label = `supabase ${args.slice(0, 2).join(' ')}`, run = runCli, wait = sleep, log = console.log } = {},
) {
  let res = { code: 1, output: '' };
  for (let attempt = 1; attempt <= attempts; attempt++) {
    // eslint-disable-next-line no-await-in-loop
    res = await run(args);
    if (res.code === 0) return res;
    if (attempt < attempts) {
      const seconds = retryWaitSeconds(res.output, attempt);
      log(`::warning::${label} failed (try ${attempt} of ${attempts}); trying again in ${seconds}s.`);
      // eslint-disable-next-line no-await-in-loop
      await wait(seconds);
    }
  }
  log(`::error::${label} still failed after ${attempts} tries.`);
  return res;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  if (args.length === 0) {
    console.error('Usage: node scripts/ci/supabase-retry.mjs <supabase args…>');
    process.exit(2);
  }
  const { code } = await runWithRetry(args);
  process.exit(code);
}
