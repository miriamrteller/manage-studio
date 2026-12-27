/**
 * Every page in the router is in its right place, and has a way in (27 Dec 2026).
 *
 * Bug: the Import page lived at /admin/settings/import with no Settings tab of its own. The tab
 * row matched it to Settings by its address and lit the first tab, Look & logo, with that tab's
 * line, and nothing in the menu led to it. The app-map test only checked that a page sat under
 * some menu address, so a page that borrowed another tab's place, or that nothing led to, passed.
 *
 * This reads every route in router.tsx, so a new page can't be missed:
 * 1. Under each menu layout (before and after "tidy_menus"), an admin page under an area is a tab
 *    itself, has its own line (PAGE_HINTS), or is a page its tab is opened from (SUB_PAGES or the
 *    tab's alsoActiveOn). Any other page now lights no tab (pageBelongsToTab), and this test asks
 *    for one of the three, so its place is a choice someone made.
 * 2. Every page has a way in: a menu line, or a link to its address somewhere in the app or in an
 *    email the server sends. The few that are reached only from outside are listed with why.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  basePath,
  navigationConfig,
  pageBelongsToTab,
  publicNavigationConfig,
  resolveActiveTab,
  ownPageHintKey,
  SUB_PAGES,
} from '@/components/Navigation/navigationConfig';

const SRC = join(__dirname, '..');
const FUNCTIONS = join(SRC, '../../../supabase/functions');
const router = readFileSync(join(SRC, 'router.tsx'), 'utf8');

/** Every page in the router: its address, and whether it only sends you somewhere else. */
const ROUTES = [...router.matchAll(/path: ["']([^"']*)["'],\s*element: (.*)$/gm)].map((m) => ({
  path: m[1] === '' || m[1].startsWith('/') ? m[1] || '/' : `/${m[1]}`,
  forwards: /<(Navigate|Forward|OldImportPageRedirect)\b/.test(m[2]) || /Redirect\b/.test(m[2]),
}));
const PAGES = ROUTES.filter((r) => !r.forwards && r.path !== '/*' && r.path !== '/');

/** An address to try for a route: each :part filled in. */
const sample = (path: string) => path.replace(/:[^/]+/g, 'x1').replace(/\/\*$/, '');

const LAYOUTS = {
  before: navigationConfig.filter((item) => !item.releaseId),
  after: navigationConfig.filter((item) => !item.retiredBy),
};

describe('every page is in its own place', () => {
  it('the router has pages to check', () => {
    expect(PAGES.length).toBeGreaterThan(60);
  });

  for (const [layout, items] of Object.entries(LAYOUTS)) {
    it(`no page borrows another tab's place (${layout} tidier menus)`, () => {
      const areas = new Map<string, typeof items>();
      for (const item of items) if (item.area) areas.set(item.area, [...(areas.get(item.area) ?? []), item]);
      const wrong: string[] = [];
      for (const page of PAGES.filter((p) => p.path.startsWith('/admin/'))) {
        const address = sample(page.path);
        let best: (typeof items)[number] | null = null;
        for (const tabs of areas.values()) {
          const tab = resolveActiveTab(address, '', tabs);
          if (tab && (!best || basePath(tab.path).length > basePath(best.path).length)) best = tab;
        }
        if (!best) continue; // under no area: no tab row at all
        if (pageBelongsToTab(address, best) || ownPageHintKey(address, best)) continue;
        wrong.push(`${page.path} would sit under ${best.path}`);
      }
      expect(wrong, 'give each a tab, its own line (PAGE_HINTS) or the tab it is opened from (SUB_PAGES)').toEqual([]);
    });
  }

  it('every page listed in SUB_PAGES is a real page, opened from a real tab', () => {
    const paths = new Set(PAGES.map((p) => p.path));
    const tabs = new Set(navigationConfig.map((item) => basePath(item.path)));
    for (const [page, tab] of Object.entries(SUB_PAGES)) {
      expect(paths.has(page), page).toBe(true);
      expect(tabs.has(tab), tab).toBe(true);
    }
  });
});

/** Pages reached only from outside the app, and why. */
const REACHED_FROM_OUTSIDE: Record<string, string> = {
  '/admin/setup/integrations/google/callback': 'Google sends the studio back here after connecting',
  '/admin/setup/integrations/smugmug/callback': 'SmugMug sends the studio back here after connecting',
  '/admin/dev/finance-walkthrough': 'a developer page, only on dev builds',
  '/auth/callback': 'the sign-in email link lands here',
  '/auth/session-handoff': 'the studio switch hands the sign-in over here',
  '/platform-owner': 'the platform owner signs in here',
  '/dashboard/admin': 'an older address for the studio Home, kept for bookmarks',
};

function files(dir: string, ext: RegExp): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === '__tests__' || name === 'node_modules' ? [] : files(path, ext);
    return ext.test(name) && !/\.test\./.test(name) ? [path] : [];
  });
}

describe('every page has a way in', () => {
  it('a menu line or a link leads to each page', () => {
    const text = [
      ...files(SRC, /\.(ts|tsx)$/).filter((f) => !f.endsWith('router.tsx')),
      ...files(FUNCTIONS, /\.ts$/),
    ]
      .map((f) => readFileSync(f, 'utf8'))
      .join('\n');
    const menu = new Set([...navigationConfig, ...publicNavigationConfig].map((item) => basePath(item.path)));
    const noWayIn = PAGES.map((p) => p.path)
      .filter((path) => !REACHED_FROM_OUTSIDE[path])
      .filter((path) => {
        // The fixed part of the address, up to the first :part.
        const fixed = path.split('/:')[0].replace(/\/\*$/, '');
        if (menu.has(fixed)) return false;
        return !new RegExp(`['"\`/]${fixed.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/^\//, '')}(['"\`/?$]|$)`).test(text);
      });
    expect(noWayIn, 'add a menu line or a link, or list it in REACHED_FROM_OUTSIDE with why').toEqual([]);
  });
});

describe('a page lights only its own tab', () => {
  const tab = (path: string) => navigationConfig.find((item) => item.path === path)!;
  it('a page under Settings that is not a tab lights no Settings tab', () => {
    expect(pageBelongsToTab('/admin/settings/setup-offer', tab('/admin/settings'))).toBe(false);
    expect(pageBelongsToTab('/admin/settings/anything-new', tab('/admin/settings'))).toBe(false);
  });
  it('the tab itself, and a page opened from it, light it', () => {
    expect(pageBelongsToTab('/admin/settings', tab('/admin/settings'))).toBe(true);
    expect(pageBelongsToTab('/admin/people/123', tab('/admin/people'))).toBe(true);
    expect(pageBelongsToTab('/admin/leads/help', tab('/admin/leads/get'))).toBe(true);
    expect(pageBelongsToTab('/admin/people/123/extra', tab('/admin/people'))).toBe(false);
  });
});
