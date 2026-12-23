import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  EDGE_FUNCTION_LIMIT,
  assessRepo,
  assessRemote,
  remoteMarkdown,
  repoFunctions,
} from './edge-function-limit.mjs';

test('the limit is the Supabase Free plan limit of 100', () => {
  assert.equal(EDGE_FUNCTION_LIMIT, 100);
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
  const at = assessRepo(100);
  assert.equal(at.level, 'warning');
  assert.match(at.message, /limit of 100 is reached/);
});

test('repo: over the limit fails with a plain message', () => {
  const r = assessRepo(101);
  assert.equal(r.level, 'error');
  assert.match(r.message, /1 more than the Supabase limit of 100/);
});

test('remote: leftovers count towards the limit after the next deploy', () => {
  const repo = Array.from({ length: 100 }, (_, i) => `f${i}`);
  const r = assessRemote({ repo, remote: [...repo.slice(0, 99), 'old-one'] });
  assert.deepEqual(r.leftovers, ['old-one']);
  assert.deepEqual(r.notDeployed, ['f99']);
  assert.equal(r.afterDeploy, 101);
  assert.equal(r.level, 'error');
  assert.match(remoteMarkdown('dev', r), /over the limit: the deploy will fail/);
});

test('remote: a leftover with room to spare only warns', () => {
  const r = assessRemote({ repo: ['a', 'b'], remote: ['a', 'b', 'gone'] });
  assert.equal(r.level, 'warning');
  assert.equal(r.afterDeploy, 3);
});

test('remote: matching the repo with room to spare is fine', () => {
  const r = assessRemote({ repo: ['a', 'b'], remote: ['a', 'b'] });
  assert.equal(r.level, 'ok');
  assert.deepEqual(r.leftovers, []);
});
