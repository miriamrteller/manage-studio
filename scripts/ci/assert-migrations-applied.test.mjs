import { test } from 'node:test';
import assert from 'node:assert/strict';
import { missingVersions, remoteVersions } from './assert-migrations-applied.mjs';

const LIST = `
   Local          | Remote         | Time (UTC)
  ----------------|----------------|---------------------
   20261228000428 | 20261228000428 | 2026-12-28 00:04:28
   20261228001624 |                | 2026-12-28 00:16:24
   20261228002207 | 20261228002207 | 2026-12-28 00:22:07
`;

test('a version db push refused (out of order) is reported missing', () => {
  const remote = remoteVersions(LIST);
  assert.deepEqual([...remote].sort(), ['20261228000428', '20261228002207']);
  const files = ['20261228000428_a.sql', '20261228001624_b.sql', '20261228002207_c.sql'];
  assert.deepEqual(missingVersions(files, remote), ['20261228001624']);
});

// Copied from a real deploy-prod log (28 Dec 2026, CLI v2.109): the CLI wraps cells in backticks.
const REAL_LIST = [
  '   `20261228000428` | `20261228000428` | `2026-12-28 00:04:28` ',
  '   `20261228002207` | `20261228002207` | `2026-12-28 00:22:07` ',
  '   `20261228004917` | ` `              | `2026-12-28 00:49:17` ',
].join('\n');

test('reads the CLI\'s real output, with backticks', () => {
  const remote = remoteVersions(REAL_LIST);
  assert.deepEqual([...remote].sort(), ['20261228000428', '20261228002207']);
  assert.deepEqual(
    missingVersions(['20261228000428_a.sql', '20261228002207_b.sql', '20261228004917_c.sql'], remote),
    ['20261228004917'],
  );
});

test('nothing missing when every file is in the history', () => {
  assert.deepEqual(missingVersions(['20261228000428_a.sql'], remoteVersions(LIST)), []);
});

test('unreadable output gives no versions (the script then fails, never passes)', () => {
  assert.equal(remoteVersions('Connecting to remote database...').size, 0);
});
