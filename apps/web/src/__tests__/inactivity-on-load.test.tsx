// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  order: [] as string[],
  session: { user: { id: 'u1' } } as { user: { id: string } } | null,
  getSession: vi.fn(),
  signOutDelay: 0,
}));

vi.mock('@/lib/supabase', () => ({
  supabase: {
    auth: {
      getSession: (...args: unknown[]) => h.getSession(...args),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => undefined } } }),
    },
  },
}));
vi.mock('@/lib/inactivity/signOutForInactivity', () => ({
  signOutForInactivity: vi.fn(async () => {
    await new Promise((r) => setTimeout(r, h.signOutDelay));
    h.order.push('signed-out');
  }),
}));

import { enforceInactivityOnLoad } from '@/lib/inactivity/enforceOnLoad';
import { LAST_ACTIVITY_KEY, readLastActivity } from '@/lib/inactivity/activityStore';
import { INACTIVITY_LIMIT_MS, pageNeedsSignIn } from '@/lib/inactivity/config';
import { GOOGLE_CALENDAR_CALLBACK_PATH, OAUTH_CALLBACK_PATHS } from '@shared/appPaths';

const replaceState = vi.fn();
const realLocation = window.location;
const HOUR = 60 * 60 * 1000;
const NOW = new Date('2026-11-04T09:00:00Z').getTime();

beforeEach(() => {
  localStorage.clear();
  h.order = [];
  h.session = { user: { id: 'u1' } };
  h.signOutDelay = 0;
  h.getSession.mockReset();
  h.getSession.mockImplementation(async () => ({ data: { session: h.session } }));
  // Assert the call, not a real page load.
  replaceState.mockReset();
  // A signed-in page (the studio's admin) unless a test opens another address.
  Object.defineProperty(window, 'location', {
    configurable: true,
    value: { ...realLocation, pathname: '/admin/projects', replace: replaceState },
  });
});
afterEach(() => {
  Object.defineProperty(window, 'location', { configurable: true, value: realLocation });
  vi.restoreAllMocks();
});

describe('enforceInactivityOnLoad (browser reopened the next day)', () => {
  it('signs out a stale session and switches the address to the sign-in page with the notice', async () => {
    localStorage.setItem(LAST_ACTIVITY_KEY, String(NOW - 20 * HOUR));
    expect(await enforceInactivityOnLoad(NOW)).toBe(true);
    expect(h.order).toEqual(['signed-out']);
    expect(replaceState).toHaveBeenCalledWith('/login?reason=inactivity');
  });

  it('does not touch a recent session, and does not even look it up (no delay on a normal load)', async () => {
    localStorage.setItem(LAST_ACTIVITY_KEY, String(NOW - 10 * 60 * 1000));
    expect(await enforceInactivityOnLoad(NOW)).toBe(false);
    expect(h.getSession).not.toHaveBeenCalled();
    expect(h.order).toEqual([]);
    expect(replaceState).not.toHaveBeenCalled();
  });

  it('exactly the limit is still fine; a moment more is not', async () => {
    localStorage.setItem(LAST_ACTIVITY_KEY, String(NOW - INACTIVITY_LIMIT_MS));
    expect(await enforceInactivityOnLoad(NOW)).toBe(false);
    localStorage.setItem(LAST_ACTIVITY_KEY, String(NOW - INACTIVITY_LIMIT_MS - 1));
    expect(await enforceInactivityOnLoad(NOW)).toBe(true);
  });

  it('never signs anyone out when there is no recorded time (first load after this feature)', async () => {
    expect(await enforceInactivityOnLoad(NOW)).toBe(false);
    expect(h.getSession).not.toHaveBeenCalled();
  });

  it('a stale time with nobody signed in just drops the stale time (no notice for a visitor)', async () => {
    h.session = null;
    localStorage.setItem(LAST_ACTIVITY_KEY, String(NOW - 20 * HOUR));
    expect(await enforceInactivityOnLoad(NOW)).toBe(false);
    expect(h.order).toEqual([]);
    expect(readLastActivity()).toBeNull();
    expect(replaceState).not.toHaveBeenCalled();
  });

  it('a session lookup that never answers still signs the stale user out, within the wait limit', async () => {
    vi.useFakeTimers();
    try {
      h.getSession.mockImplementation(() => new Promise(() => undefined)); // stuck refresh
      localStorage.setItem(LAST_ACTIVITY_KEY, String(NOW - 20 * HOUR));
      const result = enforceInactivityOnLoad(NOW);
      await vi.advanceTimersByTimeAsync(6_100);
      await expect(result).resolves.toBe(true);
      expect(h.order).toEqual(['signed-out']);
      expect(replaceState).toHaveBeenCalledWith('/login?reason=inactivity');
    } finally {
      vi.useRealTimers();
    }
  });

  it('if the session lookup fails it does not sign anyone out or block the app', async () => {
    h.getSession.mockRejectedValue(new Error('offline'));
    localStorage.setItem(LAST_ACTIVITY_KEY, String(NOW - 20 * HOUR));
    await expect(enforceInactivityOnLoad(NOW)).resolves.toBe(false);
    expect(h.order).toEqual([]);
  });
});

/**
 * Gallery email bug (24 Dec 2026): a client whose browser still held a session from days
 * before pressed the gallery email's button (/shop/<token>). The load check signed the old
 * session out and swapped the page for the sign-in page, so the link that signs them in
 * never ran. A link page must open, signed out, and do its own sign-in.
 */
describe('gallery email bug: an emailed link opens even after a long break', () => {
  const at = (pathname: string) =>
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { ...realLocation, pathname, replace: replaceState },
    });

  it.each([
    '/shop/tok123', // the gallery email's button
    '/signin', // "Go to my page" (token in the fragment)
    '/pay/tok123',
    '/photo-order/tok123',
    '/quote/tok123',
    '/auth/callback',
    '/unsubscribe/tok123',
    '/',
  ])('%s: signs the stale session out but stays on the page', async (pathname) => {
    at(pathname);
    localStorage.setItem(LAST_ACTIVITY_KEY, String(NOW - 20 * HOUR));
    expect(await enforceInactivityOnLoad(NOW)).toBe(false);
    expect(h.order).toEqual(['signed-out']);
    expect(replaceState).not.toHaveBeenCalled();
  });

  it.each(['/admin', '/admin/projects', '/teach', '/platform/features', '/dashboard/portal', '/photos/e1'])(
    '%s (needs sign-in): goes to the sign-in page with the notice',
    async (pathname) => {
      at(pathname);
      localStorage.setItem(LAST_ACTIVITY_KEY, String(NOW - 20 * HOUR));
      expect(await enforceInactivityOnLoad(NOW)).toBe(true);
      expect(replaceState).toHaveBeenCalledWith('/login?reason=inactivity');
    },
  );

  it('the platform owner notice page is not mistaken for a platform page', () => {
    expect(pageNeedsSignIn('/platform-owner')).toBe(false);
  });
});

/**
 * Google Calendar connect bug (29 Dec 2026): Google always returns to the one callback on
 * app.<root>. The admin's browser still held an old session there, so the load check signed it
 * out and swapped the callback for the sign-in page. The code and state were thrown away and
 * the studio stayed "Not connected". A provider's return page must stay, signed out, and pass
 * the code on to the studio's own address.
 */
describe('Google Calendar connect bug: an OAuth return page is never swapped for sign-in', () => {
  const at = (pathname: string) =>
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { ...realLocation, pathname, replace: replaceState },
    });

  it.each([...OAUTH_CALLBACK_PATHS, `${GOOGLE_CALENDAR_CALLBACK_PATH}/`])(
    '%s: signs the stale session out but stays on the page',
    async (pathname) => {
      at(pathname);
      localStorage.setItem(LAST_ACTIVITY_KEY, String(NOW - 20 * HOUR));
      expect(await enforceInactivityOnLoad(NOW)).toBe(false);
      expect(h.order).toEqual(['signed-out']);
      expect(replaceState).not.toHaveBeenCalled();
    },
  );

  it('covers both providers, and other set-up pages still need sign-in', () => {
    expect(OAUTH_CALLBACK_PATHS).toEqual(
      expect.arrayContaining(['/admin/setup/integrations/google/callback', '/admin/setup/integrations/smugmug/callback']),
    );
    expect(pageNeedsSignIn('/admin/setup/integrations/google')).toBe(true);
    expect(pageNeedsSignIn('/admin/bookings/diary/settings')).toBe(true);
  });
});

describe('the app does not draw anything until that check has finished', () => {
  const render = vi.fn();
  let finishCheck: (v: boolean) => void = () => undefined;

  beforeEach(() => {
    vi.resetModules();
    render.mockReset();
    document.body.innerHTML = '<div id="root"></div>';
    vi.doMock('react-dom/client', () => ({ default: { createRoot: () => ({ render }) } }));
    vi.doMock('@/App.tsx', () => ({ default: () => null }));
    vi.doMock('@/fonts', () => ({}));
    vi.doMock('@/index.css', () => ({}));
    vi.doMock('@/lib/monitoring', () => ({ initMonitoring: () => undefined }));
    vi.doMock('@/lib/inactivity/enforceOnLoad', () => ({
      enforceInactivityOnLoad: () =>
        new Promise<boolean>((resolve) => {
          finishCheck = resolve;
        }).then((v) => {
          h.order.push('check-finished');
          return v;
        }),
    }));
    render.mockImplementation(() => h.order.push('rendered'));
  });

  it('renders only after the check has finished and nobody was signed out', async () => {
    await import('../main');
    await Promise.resolve();
    expect(render).not.toHaveBeenCalled(); // no dashboard while the check runs
    finishCheck(false);
    await vi.waitFor(() => expect(render).toHaveBeenCalledTimes(1));
    expect(h.order).toEqual(['check-finished', 'rendered']);
  });

  it('after a sign-out the page is reloading, so it does not draw the old page; a safety timer still draws if the reload never happens', async () => {
    vi.useFakeTimers();
    try {
      await import('../main');
      finishCheck(true);
      await vi.advanceTimersByTimeAsync(100);
      expect(render).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(8_000);
      expect(render).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('draws within the safety limit even when the check never finishes', async () => {
    vi.useFakeTimers();
    try {
      await import('../main');
      await vi.advanceTimersByTimeAsync(8_100);
      expect(render).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('still renders if the check itself fails', async () => {
    vi.doMock('@/lib/inactivity/enforceOnLoad', () => ({ enforceInactivityOnLoad: () => Promise.reject(new Error('boom')) }));
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await import('../main');
    await vi.waitFor(() => expect(render).toHaveBeenCalledTimes(1));
  });
});
