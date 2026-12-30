/**
 * Small grey words must be readable: text-gray-400 on white is 2.5 to 1, and WCAG asks for 4.5.
 * It sat mostly on "nothing here yet" lines, which no example studio shows, so no scan met it.
 * Use text-gray-500 (4.8 to 1) or darker.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { expect, it } from 'vitest';

const SRC = resolve(__dirname, '..');

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === '__tests__' || name === 'demo' ? [] : files(path);
    return name.endsWith('.tsx') ? [path] : [];
  });
}

it('no text is a grey too pale to read', () => {
  const pale = files(SRC).filter((path) => /\btext-gray-(?:300|400)\b/.test(readFileSync(path, 'utf8')));
  expect(pale.map((path) => relative(SRC, path))).toEqual([]);
});
