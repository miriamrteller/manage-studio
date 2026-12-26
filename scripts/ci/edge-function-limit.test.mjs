import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  pruneTargets,
  PROD_REF,
  EDGE_FUNCTION_LIMIT,
  assessRepo,
  assessRemote,
  remoteMarkdown,
  repoFunctions,
} from './edge-function-limit.mjs';

test('the most we allow is 99: Supabase refused a deploy at 100', () => {
  assert.equal(EDGE_FUNCTION_LIMIT, 99);
});

test('repoFunctions counts folders with an index.ts, not _shared or tests', () => {
  const dir = mkdtempSync(join(tmpdir(), 'fns-'));
  for (const n of ['a', 'b', '_shared', 'tests', 'no-index']) mkdirSync(join(dir, n));
  for (const n of ['a', 'b', '_shared', 'tests']) writeFileSync(join(dir, n, 'index.ts'), '');
  writeFileSync(join(dir, 'import_map.json'), '{}');
  assert.deepEqual(repoFunctions(dir), ['a', 'b']);
});

test('repo: well under the limit is fine', () => {
  assert.equal(assessRepo(80).level, 'ok');
});

test('repo: close to the limit, or exactly at it, warns', () => {
  assert.equal(assessRepo(95).level, 'warning');
  const at = assessRepo(99);
  assert.equal(at.level, 'warning');
  assert.match(at.message, /the most we allow \(99\) is reached/);
});

test('repo: 100 fails with a plain message', () => {
  const r = assessRepo(100);
  assert.equal(r.level, 'error');
  assert.match(r.message, /1 more than the 99 we allow/);
});

test('remote: leftovers count towards the limit after the next deploy', () => {
  const repo = Array.from({ length: 99 }, (_, i) => `f${i}`);
  const r = assessRemote({ repo, remote: [...repo.slice(0, 98), 'old-one'] });
  assert.deepEqual(r.leftovers, ['old-one']);
  assert.deepEqual(r.notDeployed, ['f98']);
  assert.equal(r.afterDeploy, 100);
  assert.equal(r.level, 'error');
  assert.match(remoteMarkdown('dev', r), /over the limit: the deploy will fail/);
});

test('remote: a leftover with room to spare only warns', () => {
  const r = assessRemote({ repo: ['a', 'b'], remote: ['a', 'b', 'gone'] });
  assert.equal(r.level, 'warning');
  assert.equal(r.afterDeploy, 3);
});

test('remote: 100 on a project is a problem even with no leftovers', () => {
  const repo = Array.from({ length: 100 }, (_, i) => `f${i}`);
  assert.equal(assessRemote({ repo, remote: repo }).level, 'error');
});

test('remote: matching the repo with room to spare is fine', () => {
  const r = assessRemote({ repo: ['a', 'b'], remote: ['a', 'b'] });
  assert.equal(r.level, 'ok');
  assert.deepEqual(r.leftovers, []);
});

test('#817: dev leftovers are deleted after a deploy, prod is never touched', () => {
  const repo = ['accept-quote', 'checkout'];
  const remote = ['accept-quote', 'checkout', 'verify-grow-credentials'];
  assert.deepEqual(pruneTargets({ repo, remote, ref: 'acmujrhavgbamdilzuew' }), ['verify-grow-credentials']);
  assert.throws(() => pruneTargets({ repo, remote, ref: PROD_REF }), /prod/);
  assert.throws(() => pruneTargets({ repo, remote, ref: '' }), /prod/);
  assert.deepEqual(pruneTargets({ repo, remote: repo, ref: 'acmujrhavgbamdilzuew' }), []);
});
