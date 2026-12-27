/**
 * Prevention for the gallery email bug (24 Dec 2026, #825): the automatic sign-out on load
 * replaced an emailed link (/shop/<token>) with the sign-in page, so the link never ran.
 * Since #825 it moves only pages where pageNeedsSignIn() is true. This keeps that list in
 * step with the router: every page behind a sign-in guard is on it, and no page outside a
 * guard (emailed links, public pages) is. A new guarded page, or a new link page under a
 * guarded prefix, fails here instead of in a client's inbox.
 * Run: pnpm -C apps/web test sign-in-pages-match-router
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { pageNeedsSignIn } from '@/lib/inactivity/config';

const routerSource = readFileSync(resolve(__dirname, '../router.tsx'), 'utf8');

/** Every `{ path: '...', element: ... }` line: the path and whether a *Route guard wraps it. */
const routes = [...routerSource.matchAll(/\{\s*path:\s*["']([^"']+)["']\s*,\s*element:\s*(<[^\n]*)/g)].map((m) => ({
  path: `/${m[1].replace(/^\//, '')}`
    .replace(/:[A-Za-z]+/g, 'x')
    .replace(/\*$/, 'x'),
  guarded: /^<(?:[A-Z][A-Za-z]*)?Route>/.test(m[2].trim()),
}));

describe('pages that need sign-in match the router', () => {
  it('finds the routes', () => {
    expect(routes.length).toBeGreaterThan(50);
    expect(routes.some((r) => r.path === '/shop/x' && !r.guarded)).toBe(true);
  });

  it('every page behind a sign-in guard is a page that needs sign-in', () => {
    const missing = routes.filter((r) => r.guarded && !pageNeedsSignIn(r.path)).map((r) => r.path);
    expect(missing).toEqual([]);
  });

  it('no page without a guard outside the studio and client areas is treated as needing sign-in', () => {
    // Unguarded pages under a guarded area (old /admin/... addresses that redirect) may stay on it.
    const wrong = routes
      .filter((r) => !r.guarded && pageNeedsSignIn(r.path) && !/^\/(admin|dashboard)(\/|$)/.test(r.path))
      .map((r) => r.path);
    expect(wrong).toEqual([]);
  });
});
