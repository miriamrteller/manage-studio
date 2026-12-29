/**
 * Bug (27 Dec 2026): on Windows the area tab row (Bookings › Services / Diary) showed small up and
 * down scrollbar arrows. The row scrolled sideways (overflow-x: auto), which makes the browser
 * scroll it up and down as well, and each tab hung 1px below the row (-mb-px), so there was
 * something to scroll. This guard catches the whole kind: a row that scrolls sideways must say it
 * never scrolls up and down, and nothing inside such a row may hang below it.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = join(__dirname, '..');

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === '__tests__' ? [] : files(path);
    return path.endsWith('.tsx') ? [path] : [];
  });
}

describe('a sideways-scrolling row never shows an up/down scrollbar', () => {
  it('no file mixes a sideways-scrolling row with tabs that hang below it, unless the row hides up/down scrolling', () => {
    const offenders: string[] = [];
    for (const file of files(SRC)) {
      const text = readFileSync(file, 'utf8');
      if (!/overflow-x-auto/.test(text) || !/-mb-px/.test(text)) continue;
      const rows = text.match(/className="[^"]*overflow-x-auto[^"]*"/g) ?? [];
      if (rows.some((row) => !/overflow-y-hidden/.test(row))) offenders.push(relative(SRC, file));
    }
    expect(offenders).toEqual([]);
  });

  it('the area tab row scrolls only sideways', () => {
    // Since 29 Dec 2026 the area row's classes live in the one shared tabs piece (tabs-one-look-guard).
    const area = readFileSync(join(SRC, 'components/Navigation/AreaTabs.tsx'), 'utf8');
    const shared = readFileSync(join(SRC, 'components/ui/tabs.tsx'), 'utf8');
    expect(area).toMatch(/className=\{TOP_TAB_LIST_CLASS\}/);
    expect(shared).toMatch(/TOP_TAB_LIST_CLASS =\s*'[^']*overflow-x-auto (md:)?overflow-y-hidden/);
    for (const text of [area, shared]) expect(text).not.toMatch(/-mb-px/);
  });
});
