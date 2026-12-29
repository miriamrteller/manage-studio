#!/usr/bin/env node
/**
 * A promise nobody waits for fails without a word: the save didn't happen and the screen says it
 * did. On the lines a change adds in the app and the shared code, every promise is awaited, caught,
 * or marked `void` when it really doesn't matter. A database call counts as one. (On the server,
 * ratchets.mjs finds a database call that is neither awaited nor looked at.)
 *
 *   node scripts/ci/code/unwatched-promises.mjs <base-ref> [--warn]
 */
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isChecked } from './ratchets.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '../../..');

/** The line numbers each file gains, from `git diff -U0`: Map(file -> Set(line)). */
export function addedLines(diff) {
  const out = new Map();
  let lines = null;
  for (const l of diff.split('\n')) {
    let m;
    if ((m = l.match(/^\+\+\+ b\/(.+)$/))) out.set(m[1], (lines = new Set()));
    else if (l.startsWith('+++ ')) lines = null;
    else if (lines && (m = l.match(/^@@ -\S+ \+(\d+)(?:,(\d+))? @@/))) {
      for (let i = 0; i < Number(m[2] ?? 1); i += 1) lines.add(Number(m[1]) + i);
    }
  }
  return out;
}

/** The unwatched promises in these files (repo paths): [{ file, line, text }]. */
export async function unwatched(files, { cwd = root } = {}) {
  const need = createRequire(join(root, 'apps/web/package.json'));
  const { ESLint } = await import(pathToFileURL(need.resolve('eslint')).href);
  const tseslint = (await import(pathToFileURL(need.resolve('typescript-eslint')).href)).default;
  const eslint = new ESLint({
    cwd,
    overrideConfigFile: true,
    allowInlineConfig: false,
    overrideConfig: [
      {
        files: ['**/*.{ts,tsx}'],
        languageOptions: { parser: tseslint.parser, parserOptions: { projectService: true, tsconfigRootDir: cwd } },
        plugins: { '@typescript-eslint': tseslint.plugin },
        rules: { '@typescript-eslint/no-floating-promises': ['error', { checkThenables: true }] },
      },
    ],
  });
  const found = [];
  for (const r of await eslint.lintFiles(files)) {
    const file = r.filePath.slice(cwd.length + 1);
    for (const m of r.messages) {
      if (m.fatal) throw new Error(`${file}: ${m.message}`);
      if (m.ruleId) found.push({ file, line: m.line, endLine: m.endLine ?? m.line });
    }
  }
  return found;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  process.chdir(root);
  const warnOnly = process.argv.includes('--warn');
  const git = (...a) => execFileSync('git', a, { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  const from = git('merge-base', process.argv[2] || 'origin/main', 'HEAD').trim();
  const added = addedLines(git('diff', '-U0', '-M', from, '--', 'apps/web/src', 'packages/shared/src'));
  const files = [...added.keys()].filter((f) => isChecked(f) && added.get(f).size && existsSync(f));
  const found = files.length ? await unwatched(files) : [];
  const mine = found.filter((f) => [...added.get(f.file)].some((l) => l >= f.line && l <= f.endLine));
  for (const f of mine) console.log(`::${warnOnly ? 'warning' : 'error'} file=${f.file},line=${f.line}::Nobody waits for this promise, so a failure is never seen. Await it, catch it, or put void in front when it doesn't matter.`);
  if (!mine.length) console.log(`Every new promise is waited for (${files.length} changed files).`);
  process.exit(mine.length && !warnOnly ? 1 : 0);
}
