// The coding rules stay short enough to be read, in one place, and true: each check a rule names exists.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { QUESTIONS } from './pr-questions.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const read = (f) => readFileSync(join(root, f), 'utf8');
const main = read('CLAUDE.md');
const details = readdirSync(join(root, '.claude/rules')).map((f) => `.claude/rules/${f}`);

test('CLAUDE.md is under 200 lines, and each detail file under 80', () => {
  assert.ok(main.split('\n').length <= 200, 'CLAUDE.md is too long to be followed: move details to .claude/rules/');
  for (const f of details) assert.ok(read(f).split('\n').length <= 80, `${f} is too long`);
});

test('CLAUDE.md names every detail file, and they all exist', () => {
  for (const f of details) assert.ok(main.includes(`\`${f}\``), `CLAUDE.md doesn't name ${f}`);
  for (const [, f] of main.matchAll(/`(\.claude\/rules\/[^`]+)`/g)) assert.ok(existsSync(join(root, f)), `${f} doesn't exist`);
});

test('each check and question a rule names exists', () => {
  const texts = [main, ...details.map(read)];
  let checks = 0;
  for (const t of texts) {
    for (const [, list] of t.matchAll(/\[check: ([^\]]+)\]/g)) {
      for (const [, f] of list.matchAll(/`([^`]+)`/g)) {
        checks += 1;
        assert.ok(existsSync(join(root, f)), `a rule names the check ${f}, which doesn't exist`);
      }
    }
    for (const [, q] of t.matchAll(/\[question: ([^\]]+)\]/g)) assert.ok(QUESTIONS.includes(q), `no question "${q}"`);
  }
  assert.ok(checks >= 8);
});

test('there is one set of rules: the old files stay gone', () => {
  for (const f of ['.instructions.md', '.cursorrules', 'AGENTS.md', '.github/copilot-instructions.md']) {
    assert.ok(!existsSync(join(root, f)), `${f}: put rules in CLAUDE.md or .claude/rules/`);
  }
  for (const f of readdirSync(join(root, '.cursor/rules'))) assert.match(read(`.cursor/rules/${f}`), /CLAUDE\.md/);
});
