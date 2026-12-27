import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

/*
 * Prevention for "the example studio couldn't be closed with Back on a phone" (27 Dec 2026).
 * The example studio runs in a frame on the website, and a frame shares the browser's history
 * with the page around it: any page change that adds a history step makes the phone's Back
 * move around inside the example instead of closing it. So in the demo, page changes go
 * through goToHash (a replacement), and framedHistory.ts turns the app's own changes into
 * replacements before anything else runs.
 */
const DEMO = __dirname;

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return files(path);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });
}

// Ways of adding a history step from code.
const ADDS_A_STEP = [
  /location\.hash\s*=(?!=)/,
  /location\.href\s*=(?!=)/,
  /location\.assign\(/,
  /history\.pushState\(/,
  /\bnavigate\(-?\d/, // navigate(-1) walks the shared history
];

describe('the example studio adds no history steps when framed', () => {
  it('no demo code adds a history step (use goToHash)', () => {
    const offenders: string[] = [];
    for (const file of files(DEMO)) {
      if (file.endsWith('framedHistory.ts')) continue;
      readFileSync(file, 'utf8')
        .split('\n')
        .forEach((line, i) => {
          if (/^(\/\/|\/\*|\*)/.test(line.trim())) return;
          if (ADDS_A_STEP.some((re) => re.test(line))) offenders.push(`${relative(DEMO, file)}:${i + 1}: ${line.trim()}`);
        });
    }
    expect(offenders).toEqual([]);
  });

  it('main.tsx keeps the history in place before the app starts', () => {
    const main = readFileSync(join(DEMO, 'main.tsx'), 'utf8');
    const keep = main.indexOf('keepFramedHistoryInPlace();');
    expect(keep).toBeGreaterThan(-1);
    expect(keep).toBeLessThan(main.indexOf('.render('));
  });
});
