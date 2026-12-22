/**
 * Cache keys are built only with queryKeys (src/lib/queryKeys.ts). A key typed by hand
 * can drift from the one a screen reads, and that screen then shows old data after a save.
 * ESLint stops literal keys inside queryKey: and the cache calls; this test catches the
 * rest (a key kept in a variable or returned from a helper), naming the file and line.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { queryKeys } from '@/lib/queryKeys';

const SRC = resolve(__dirname, '..');
const HOME = join(SRC, 'lib/queryKeys.ts');
const COMMENT = /^\s*(\/\/|\/\*|\*)/;

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return ['__tests__', 'demo', 'test'].includes(name) ? [] : sourceFiles(path);
    return /\.(ts|tsx)$/.test(name) && !/\.(d|test)\.tsx?$/.test(name) ? [path] : [];
  });
}

describe('cache keys have one home', () => {
  it('names each key once', () => {
    const roots = Object.values(queryKeys).map((build) => build()[0]);
    expect(new Set(roots).size).toBe(roots.length);
  });

  it('builds keys only with queryKeys from src/lib/queryKeys.ts', () => {
    const roots = Object.values(queryKeys).map((build) => build()[0] as string);
    const escaped = roots.map((r) => r.replace(/[-/\\^$*+?.()|[\]{}]/g, '\\$&')).join('|');
    const handTyped = new RegExp(`\\[\\s*['"](${escaped})['"]\\s*[,\\]]`);
    const copies = sourceFiles(SRC)
      .filter((path) => path !== HOME)
      .flatMap((path) =>
        readFileSync(path, 'utf8')
          .split('\n')
          .flatMap((line, i) =>
            !COMMENT.test(line) && /key/i.test(line) && handTyped.test(line) ? [`${relative(SRC, path)}:${i + 1}: ${line.trim()}`] : [],
          ),
      );
    expect(copies).toEqual([]);
  });
});
