/**
 * Tabs look and sit the same on every page (owner, 29 Dec 2026: "the tabs are not consistent
 * on all pages, look at photo shop").
 *
 * Why it happened: pages drew their own tabs (Photo shop and Notifications with one style,
 * My shoots with Base UI, Finance › Payments with hand-made buttons, an unused Settings strip),
 * so each looked and behaved a little differently, and Photo shop's row was cut off on a phone.
 *
 * The one way to draw tabs is components/ui/tabs.tsx (a page's top row, or round buttons inside
 * a page), and the menu areas' row (Navigation/AreaTabs) uses the same classes. This test fails
 * on any other file that makes its own tablist or uses another library's tabs.
 * Run: pnpm -C apps/web test tabs-one-look-guard
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = resolve(__dirname, '..');
const SKIPPED_DIRS = new Set(['node_modules', '__tests__', 'test']);
const SHARED = 'components/ui/tabs.tsx';
const OWN_TABS = [
  /role\s*=\s*\{?\s*["'`]tab(list)?["'`]/,
  /from\s+['"]@base-ui\/react\/tabs['"]/,
  /from\s+['"]@radix-ui\/react-tabs['"]/,
];

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return SKIPPED_DIRS.has(name) ? [] : sourceFiles(full);
    if (!/\.(ts|tsx)$/.test(name) || /\.test\.(ts|tsx)$/.test(name) || name.endsWith('.d.ts')) return [];
    return [full];
  });
}

describe('tabs have one look', () => {
  it('no page draws its own tabs: use Tabs from components/ui/tabs', () => {
    const offenders = sourceFiles(SRC)
      .map((file) => relative(SRC, file).split('\\').join('/'))
      .filter((rel) => rel !== SHARED)
      .filter((rel) => OWN_TABS.some((re) => re.test(readFileSync(join(SRC, rel), 'utf8'))));
    expect(offenders).toEqual([]);
  });

  it('the menu areas\u2019 tab row uses the shared top-row classes', () => {
    const area = readFileSync(join(SRC, 'components/Navigation/AreaTabs.tsx'), 'utf8');
    expect(area).toMatch(/TOP_TAB_LIST_CLASS/);
    expect(area).toMatch(/topTabClass\(/);
    expect(area).toMatch(/TOP_TAB_STICKY_CLASS/);
  });
});
