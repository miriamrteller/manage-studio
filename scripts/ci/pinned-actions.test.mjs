import { test } from 'node:test';
import assert from 'node:assert/strict';
import { unpinned } from './pinned-actions.mjs';

const diff = (...added) => `--- a/w.yml\n+++ b/.github/workflows/w.yml\n@@ -1,0 +10,${added.length} @@\n${added.map((a) => `+${a}`).join('\n')}\n`;

test('a version name is found, with its line', () => {
  assert.deepEqual(unpinned(diff('      - run: x', '      - uses: a/b@v4', '        uses: "c/d@main"')).map((x) => [x.line, x.uses]), [[11, 'a/b@v4'], [12, 'c/d@main']]);
});
test('other ways to write it are found too; a comment or a command that says uses: is not', () => {
  assert.deepEqual(unpinned(diff('      - { uses: a/b@v4 }', '        "uses": a/b@v4', '        uses : a/b@v4', '      # uses: a/b@v4', '      - run: echo "uses: x"')).map((x) => x.line), [10, 11, 12]);
});
test('a full commit, our own action, and a removed line are fine', () => {
  assert.deepEqual(unpinned(diff(`      - uses: a/b@${'a1'.repeat(20)} # v4`, '      - uses: ./.github/actions/x')), []);
  assert.deepEqual(unpinned('--- a/w.yml\n+++ b/w.yml\n@@ -3 +2,0 @@\n-      - uses: a/b@v4\n'), []);
});
