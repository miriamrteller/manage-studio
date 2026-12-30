/**
 * Bug, 29 Dec 2026: Clients > Notifications showed "Something went wrong" in every example
 * studio, because it reads something the demo never had and nobody opened the page. Here every
 * page of the app is opened, as the studio and as the client, in every example studio. A new
 * page is covered as soon as the router has it.
 */
import { cleanup, render } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RouteObject } from 'react-router-dom';

const SEEDS: Record<string, () => Promise<unknown>> = {
  dance: () => import('./ballet/seed'),
  photographer: () => vi.importActual('./seed'),
  appointments: () => import('./appointments/seed'),
  therapist: () => import('./therapist/seed'),
  trainer: () => import('./trainer/seed'),
};
/** An error, or a place for the studio's word (%project%) that nothing filled in. */
const BROKEN = /Something went wrong|%[a-z_]*(project|appointment)/i;
/** Words nobody wrote: the page shows their key ("pages.notifications.family_column", seen 29 Dec 2026). */
const BARE_KEY = /(?:(?:pages|form|settings|enrolment)\.[a-z0-9_]+|common|nav|teachers|errors)\.[a-z0-9]*[a-z0-9_]+/;

/** Pages a visitor's menu never leads to: sign-in and links from emails, OpalSwift's own pages. */
const NOT_IN_THE_MENU = /^\/(login|signup|auth|create|platform|reset|new-password|legal\/print)/;

/** Waits until the page has its data: no "Loading" left, twice in a row. */
async function settled(): Promise<void> {
  for (let quiet = 0, tries = 0; quiet < 2 && tries < 125; tries++) {
    await new Promise((r) => setTimeout(r, 40));
    quiet = /Loading/.test(document.body.textContent ?? '') ? 0 : quiet + 1;
  }
}

/** The addresses of pages that need nothing filled in (no :id). */
function addresses(routes: RouteObject[], base = ''): string[] {
  return routes.flatMap((r) => {
    const path = (r.path?.startsWith('/') ? r.path : `${base}/${r.path ?? ''}`).replace(/\/+/g, '/').replace(/(.)\/$/, '$1');
    const own = r.path && !/[:*]/.test(path) ? [path] : [];
    return [...own, ...addresses(r.children ?? [], path)];
  });
}

beforeAll(() => {
  Element.prototype.scrollIntoView ??= () => {};
  window.scrollTo = () => {};
  window.matchMedia ??= ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} })) as unknown as typeof window.matchMedia;
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.open = true; };
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.open = false; };
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
  // Pages load on their own here, as in a browser, not inside act().
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = false;
});
beforeEach(() => {
  vi.resetModules();
  localStorage.clear();
  localStorage.setItem('i18nextLng', 'en');
});
afterEach(cleanup);

describe('every page of every example studio opens', () => {
  it.each(Object.keys(SEEDS))('%s', { timeout: 120_000 }, async (studio) => {
    vi.doMock('./seed', SEEDS[studio]);
    vi.doMock('@/lib/supabase', () => import('./supabase'));
    vi.doMock('@/lib/resolveTenantSubdomain', () => import('./resolveTenantSubdomain'));
    const { signInAs, demoClient } = await import('./demoClient');
    demoClient.pace = 0;
    for (const p of demoClient.db.user_profiles ?? []) p.language = 'en';
    const { default: router } = await import('../router');
    const { default: App } = await import('../App');
    // A browser loads the second language when a page needs it; here both are in from the start.
    await (await import('@/i18n/i18n')).loadLanguages(['en', 'he']);
    const pages = [...new Set(addresses(router.routes as RouteObject[]))].filter((p) => !NOT_IN_THE_MENU.test(p));

    render(<App />);
    const broken: string[] = [];
    const opened = new Set<string>();
    for (const who of ['admin', 'client'] as const) {
      signInAs(who);
      for (const page of pages.filter((p) => p.startsWith('/admin') === (who === 'admin'))) {
        await router.navigate(page);
        await new Promise((r) => setTimeout(r, 20));
        const { pathname } = router.state.location; // an old address forwards to its page
        if (opened.has(`${who} ${pathname}`)) continue;
        await settled();
        opened.add(`${who} ${router.state.location.pathname}`);
        const text = document.body.textContent ?? '';
        if (BROKEN.test(text)) broken.push(`${who} ${router.state.location.pathname}`);
        const bare = BARE_KEY.exec(text);
        if (bare) broken.push(`${who} ${router.state.location.pathname}: ${bare[0]}`);
        // One title and one main part, so tabs, history and screen readers can tell pages apart.
        // A part of the page can still be on its way when the rest has settled, so the title gets a moment.
        const titled = () => [...document.querySelectorAll('main h1')].some((h) => !h.closest('[hidden]'));
        for (let tries = 0; !titled() && tries < 75; tries++) await new Promise((r) => setTimeout(r, 40));
        if (!titled()) broken.push(`${who} ${router.state.location.pathname}: no page title (h1)`);
        if (document.querySelectorAll('main').length !== 1) broken.push(`${who} ${router.state.location.pathname}: not one <main>`);
      }
    }
    expect(broken).toEqual([]);
    expect(opened).toContain('admin /admin/people/notifications');
    expect(opened.size).toBeGreaterThan(30); // a router change that hides the pages fails here
  });
});
