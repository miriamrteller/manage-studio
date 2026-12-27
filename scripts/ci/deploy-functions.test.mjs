// Bug: releases on 24 Dec 2026 (runs 51576827800, 51579821579) stopped at
// "Deploy all Edge Functions" on a retryable 502 because the step retried once,
// after 30 s (Supabase asked for 60), and redeployed everything from scratch.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { deployAll, retryWaitSeconds, MAX_ATTEMPTS, MIN_WAIT_SECONDS } from './deploy-functions.mjs';

const BAD_GATEWAY =
  'unexpected deploy status 502: {"title":"Error 502: Bad gateway","status":502,"retryable":true,"retry_after":60}';

test('waits at least as long as Supabase asks, and longer each time', () => {
  assert.equal(retryWaitSeconds(BAD_GATEWAY, 1), 60);
  assert.equal(retryWaitSeconds(BAD_GATEWAY, 2), 120);
  assert.equal(retryWaitSeconds('{"retry_after":90}', 1), 90);
  assert.equal(retryWaitSeconds('Retry-After: 5', 1), MIN_WAIT_SECONDS, 'never less than 60 s');
  assert.equal(retryWaitSeconds('', 1), MIN_WAIT_SECONDS);
});

/** A fake CLI: `script` maps a function name (or 'bulk') to the exit codes of its calls, in order. */
function fakeCli(script) {
  const calls = [];
  const run = async (args) => {
    const name = args[2]?.startsWith('--') ? 'bulk' : args[2];
    calls.push(name);
    const codes = script[name] ?? [0];
    const code = codes.length ? codes.shift() : 0;
    return { code, output: code === 0 ? 'Deployed' : BAD_GATEWAY };
  };
  return { run, calls };
}

test('a 502 during the bulk deploy no longer fails the release', async () => {
  const waits = [];
  const { run, calls } = fakeCli({ bulk: [1], b: [1, 0] });
  const result = await deployAll({ ref: 'ref', functions: ['a', 'b', 'c'], run, wait: async (s) => waits.push(s), log: () => {} });
  assert.deepEqual(result, { ok: true, failed: [] });
  // Bulk, then one at a time; b is retried, the others are not redeployed twice.
  assert.deepEqual(calls, ['bulk', 'a', 'b', 'b', 'c']);
  assert.ok(waits.every((s) => s >= 60), `every wait is at least 60 s: ${waits}`);
});

test('the bulk deploy alone is enough when it works', async () => {
  const { run, calls } = fakeCli({});
  const result = await deployAll({ ref: 'ref', functions: ['a', 'b'], run, wait: async () => {}, log: () => {} });
  assert.equal(result.ok, true);
  assert.deepEqual(calls, ['bulk']);
});

test('a function that keeps failing fails the step, by name, after the last try', async () => {
  const { run, calls } = fakeCli({ bulk: [1], b: Array(MAX_ATTEMPTS).fill(1) });
  const result = await deployAll({ ref: 'ref', functions: ['a', 'b', 'c'], run, wait: async () => {}, log: () => {} });
  assert.deepEqual(result, { ok: false, failed: ['b'] });
  assert.equal(calls.filter((c) => c === 'b').length, MAX_ATTEMPTS);
  assert.ok(calls.includes('c'), 'carries on with the rest');
});

test('every release workflow deploys functions through this script, not a bare CLI call', () => {
  for (const wf of ['.github/workflows/deploy-prod.yml', '.github/workflows/deploy-dev.yml']) {
    const text = readFileSync(new URL(`../../${wf}`, import.meta.url), 'utf8');
    assert.match(text, /node scripts\/ci\/deploy-functions\.mjs/, `${wf} uses deploy-functions.mjs`);
    assert.doesNotMatch(text, /^\s*supabase functions deploy\b/m, `${wf} has no bare "supabase functions deploy"`);
  }
});
