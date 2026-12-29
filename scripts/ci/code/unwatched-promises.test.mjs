import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { addedLines, unwatched } from './unwatched-promises.mjs';

test('the added lines are read from a diff', () => {
  const m = addedLines('--- a/x.ts\n+++ b/x.ts\n@@ -1,0 +5,2 @@\n+a\n+b\n@@ -9 +12 @@\n-c\n+d\n--- a/y.ts\n+++ /dev/null\n@@ -1,3 +0,0 @@\n');
  assert.deepEqual([...m.get('x.ts')], [5, 6, 12]);
  assert.equal(m.size, 1);
});

test('a promise nobody waits for is found; await, catch and void are fine', async () => {
  const cwd = realpathSync(mkdtempSync(join(tmpdir(), 'promises-')));
  writeFileSync(join(cwd, 'tsconfig.json'), '{"compilerOptions":{"strict":true,"target":"ES2022","types":[]},"include":["*.ts"]}');
  writeFileSync(join(cwd, 'a.ts'), 'async function save() {}\nexport async function f() {\n  save();\n  await save();\n  void save();\n  save().catch(() => 0);\n  db.delete();\n  await db.delete();\n}\ndeclare const db: { delete(): PromiseLike<void> };\n');
  assert.deepEqual((await unwatched(['a.ts'], { cwd })).map((x) => x.line), [3, 7]);
});
