/**
 * Ask OpalSwift searches an "app map" of the admin pages' wording
 * (supabase/functions/_shared/app-map.ts). It must match the app.
 * If this fails, run: node scripts/build-app-map.mjs
 * Run: pnpm -C apps/web test assistant-app-map
 */
import { describe, expect, it } from 'vitest';
// @ts-expect-error -- plain .mjs build script without types
import { buildAppMapSource } from '../../../../scripts/build-app-map.mjs';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

describe('assistant app map', () => {
  it('matches the admin pages and their wording (run node scripts/build-app-map.mjs)', () => {
    const current = readFileSync(join(__dirname, '../../../../supabase/functions/_shared/app-map.ts'), 'utf8');
    expect(current === buildAppMapSource()).toBe(true);
  });
});

describe('every admin page has a way in from the menu', () => {
  // A page with no menu line was once named "Home" by Ask OpalSwift, which sent the owner to the
  // Home page to look for Notifications. Each admin page must be a menu tab or opened from one.
  it('each page in the app map is a menu page, or under one other than Home', async () => {
    const { APP_MAP } = await import('../../../../supabase/functions/_shared/app-map');
    const { navigationConfig, basePath } = await import('@/components/Navigation/navigationConfig');
    const menu = new Set(navigationConfig.filter((item) => item.sectionKey === 'main').map((item) => item.path));
    const menuBases = new Set([...menu].map(basePath));
    const orphans: string[] = [];
    for (const pages of Object.values(APP_MAP)) {
      for (const path of Object.keys(pages)) {
        if (menu.has(path)) continue;
        if (path.includes('?')) {
          orphans.push(path);
          continue;
        }
        let parent = path.slice(0, path.lastIndexOf('/'));
        let found = false;
        while (parent.length > '/admin'.length) {
          if (menuBases.has(parent)) found = true;
          parent = parent.slice(0, parent.lastIndexOf('/'));
        }
        if (!found) orphans.push(path);
      }
    }
    expect([...new Set(orphans)]).toEqual([]);
  });
});
