/**
 * Ask OpalSwift searches an "app map" built from the app's code
 * (supabase/functions/_shared/app-map.ts): every page, its dialogs and forms, and
 * their wording. It must match the app, so the code stays the source of truth.
 * If this fails, run: node scripts/build-app-map.mjs
 * Run: pnpm -C apps/web test assistant-app-map
 */
import { describe, expect, it } from 'vitest';
// @ts-expect-error -- plain .mjs build script without types
import * as appMapScript from '../../../../scripts/build-app-map.mjs';
// @ts-expect-error -- plain .mjs build script without types
import { buildAppMapSource, collectAppMap, gateOf } from '../../../../scripts/build-app-map.mjs';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

describe('assistant app map', () => {
  it('matches the admin pages and their wording (run node scripts/build-app-map.mjs)', () => {
    const current = readFileSync(join(__dirname, '../../../../supabase/functions/_shared/app-map.ts'), 'utf8');
    expect(current === buildAppMapSource()).toBe(true);
  });

  it('has every studio admin page and the teachers\' page in the router', async () => {
    const { APP_PAGES } = await import('../../../../supabase/functions/_shared/app-map');
    const router = readFileSync(join(__dirname, '../router.tsx'), 'utf8');
    const missing: string[] = [];
    // Pages with nothing to read: the guides themselves, dev pages, and an old address that only forwards.
    const leftOut = new Set(['/admin/help', '/admin/ideas', '/admin/settings', '/admin/settings/stripe']);
    for (const m of router.matchAll(/path: "((?:admin|teach)[^"]*)", element: <(?:AdminRoute|TeacherRoute)><\w+ \/>/g)) {
      const path = `/${m[1].split('/:')[0]}`;
      if (leftOut.has(path) || path.startsWith('/admin/dev')) continue;
      if (!(path in APP_PAGES)) missing.push(path);
    }
    // A page added in a way the builder doesn't read must not go unseen.
    expect(missing).toEqual([]);
    expect(Object.keys(APP_PAGES).filter((path) => path.startsWith('/admin/settings?tab=')).length).toBeGreaterThan(3);
  });
});

describe('every admin page has a way in from the menu', () => {
  // A page with no menu line was once named "Home" by Ask OpalSwift, which sent the owner to the
  // Home page to look for Notifications. Each admin page must be a menu tab or opened from one.
  it('each page in the app map is a menu page, or under one other than Home', async () => {
    const { APP_PAGES } = await import('../../../../supabase/functions/_shared/app-map');
    const { navigationConfig, basePath } = await import('@/components/Navigation/navigationConfig');
    const menu = new Set(navigationConfig.filter((item) => item.sectionKey === 'main').map((item) => item.path));
    const menuBases = new Set([...menu].map(basePath));
    const orphans: string[] = [];
    {
      for (const [path, page] of Object.entries(APP_PAGES)) {
        if (page.kind !== 'admin') continue;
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

  // Bug (25 Dec 2026): Ask OpalSwift's map held the wording of hidden features (UPay card
  // account steps, the OpalSwift plan and trial), so it could tell a studio about them before
  // they were switched on. Hidden wording must only sit in parts tagged with its switch.
  it('keeps the wording of hidden features in parts tagged with their switch', async () => {
    const { APP_PAGES } = await import('../../../../supabase/functions/_shared/app-map');
    const { base, isCommon } = collectAppMap() as { base: { en: Map<string, string> }; isCommon: (t: string) => boolean };
    const openText = new Set<string>();
    const hiddenText = new Set<string>();
    for (const [key, raw] of base.en) {
      const text = String(raw).replace(/\s+/g, ' ').trim();
      (gateOf(key) ? hiddenText : openText).add(text);
    }
    const leaks: string[] = [];
    for (const [path, page] of Object.entries(APP_PAGES as Record<string, { parts: { part: string; gate?: string; en: string[] }[] }>)) {
      for (const part of page.parts) {
        if (part.gate) continue;
        for (const word of part.en) if (hiddenText.has(word) && !openText.has(word) && !isCommon(word)) leaks.push(`${path} ${part.part}: ${word}`);
      }
    }
    expect(leaks).toEqual([]);
    const gated = Object.values(APP_PAGES as Record<string, { parts: { gate?: string }[] }>).flatMap((p) => p.parts).filter((p) => p.gate);
<<<<<<< HEAD
    expect(new Set(gated.map((p) => p.gate))).toEqual(new Set(['card_onboarding', 'platform_plan', 'setup_for_sale'].concat([...new Set(gated.map((p) => p.gate as string))].filter((g) => g.startsWith('release:')))));
  });

  // Bug (25 Dec 2026): Ask OpalSwift described new features to studios that get them on the 1st.
  it('tags the wording of new features with their release, found from the code', () => {
    const { releaseGatedKeys } = appMapScript as { releaseGatedKeys: (known: Map<string, string>) => Map<string, string> };
    const { base } = collectAppMap() as { base: { en: Map<string, string> } };
    const byRelease = releaseGatedKeys(base.en);
    // "Owed to you" is a released feature; its page wording waits for it.
    expect(byRelease.get('owed.description')).toBe('owed_to_you');
    // Wording also shown without the release is not held back.
    expect(byRelease.has('ask_payment.button')).toBe(false);
=======
    expect(new Set(gated.map((p) => p.gate))).toEqual(new Set(['card_onboarding', 'platform_plan', 'setup_for_sale']));
>>>>>>> origin/main
  });
});
