/**
 * 1 Jan 2027: the features in packages/shared/src/releases.ts reached every studio, and 13 test
 * files failed overnight with no code change, because which features are on was decided from the
 * real date. The app reads that day only through releaseDay(), which tests set (src/test/setup.ts:
 * every feature has arrived, unless a test names an earlier day).
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = join(__dirname, '..');
const RELEASE_CHECKS = /\b(isReleasedFor|isReleaseIdFor|arrivalFor|popupItems|historyByMonth)\(/;
const REAL_DAY = /\bstudioDate\(\)|new Date\(\)|Date\.now\(\)/;

function appFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === '__tests__' || name === 'test' ? [] : appFiles(path);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });
}

describe('which features are on never comes from the real date in app code', () => {
  it('every release check is given releaseDay(), not the clock', () => {
    const wrong: string[] = [];
    for (const file of appFiles(SRC)) {
      const lines = readFileSync(file, 'utf8').split('\n');
      lines.forEach((line, i) => {
        if (RELEASE_CHECKS.test(line) && REAL_DAY.test(line)) wrong.push(`${relative(SRC, file)}:${i + 1}`);
      });
    }
    expect(wrong).toEqual([]);
  });

  it('tests start with every feature arrived, and can name another day', async () => {
    const { releaseDay } = await import('@/features/whats-new/releaseDay');
    expect(releaseDay()).toBe('9999-12-31');
  });
});
