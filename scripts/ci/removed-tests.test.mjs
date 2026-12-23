import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findRemovedTests } from './removed-tests.mjs';

test('a deleted test file is reported, a deleted source file is not', () => {
  const r = findRemovedTests('D\tapps/web/src/__tests__/part-payments.test.tsx\nD\tapps/web/src/lib/x.ts\nM\ta.test.ts', '');
  assert.deepEqual(r.deleted, ['apps/web/src/__tests__/part-payments.test.tsx']);
});

test('a newly skipped test is reported', () => {
  const diff = [
    '+++ b/apps/web/src/__tests__/a.test.ts',
    "+  it.skip('keeps Record payment', () => {",
    "+  it('still runs', () => {",
    '+++ b/apps/web/e2e/every-page.spec.ts',
    "+test.fixme('slow page', async () => {",
    '+++ b/apps/web/src/lib/skip.ts',
    "+  it.skip('not a test file')",
  ].join('\n');
  const r = findRemovedTests('', diff);
  assert.equal(r.skipped.length, 2);
  assert.match(r.skipped[0], /a\.test\.ts: it\.skip/);
});

test('a skip written inside a string is not reported', () => {
  const diff = ['+++ b/scripts/ci/x.test.mjs', `+    "+  it.skip('sample', () => {",`].join('\n');
  assert.deepEqual(findRemovedTests('', diff).skipped, []);
});
