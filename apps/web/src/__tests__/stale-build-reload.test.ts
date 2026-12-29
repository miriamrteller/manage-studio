/**
 * A page whose file isn't there (a release took it away, or is still bringing it) opens itself again
 * instead of showing the error page. Each `openPage` is the page being opened anew: only the browser's
 * session storage lasts from one to the next.
 */
import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';

function memory(): Storage {
  const m = new Map<string, string>();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v) } as Storage;
}
const stale = new TypeError('Failed to fetch dynamically imported module: https://x/assets/LoginPage-D8TWXEaQ.js');
const KEY = 'opalswift:stale-build-reload-at';

async function openPage() {
  vi.resetModules();
  return import('../lib/staleBuildReload');
}

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); sessionStorage.clear(); });

describe('stale build reload', () => {
  it('knows the stale-build errors from Chrome, Safari and Firefox', async () => {
    const { isStaleBuildError } = await openPage();
    expect(isStaleBuildError(stale)).toBe(true);
    expect(isStaleBuildError(new TypeError('Importing a module script failed.'))).toBe(true);
    expect(isStaleBuildError(new TypeError('error loading dynamically imported module'))).toBe(true);
    expect(isStaleBuildError(new Error('Unable to preload CSS for /assets/Page-x.css'))).toBe(true);
    expect(isStaleBuildError(new Error('Cannot read properties of undefined'))).toBe(false);
  });

  it('reloads at once, then waits longer each time, then leaves it to the error page', async () => {
    const storage = memory();
    const reload = vi.fn();
    let now = 1_000_000;
    const { STALE_RELOAD_WAITS_MS } = await openPage();
    for (const wait of STALE_RELOAD_WAITS_MS) {
      const page = await openPage();
      reload.mockClear();
      expect(page.reloadForStaleBuild(stale, { now, storage, reload })).toBe(true);
      // Every other file that fails in the meantime waits for the same reload.
      expect(page.reloadForStaleBuild(stale, { now, storage, reload })).toBe(true);
      if (wait) {
        vi.advanceTimersByTime(wait - 1);
        expect(reload).not.toHaveBeenCalled();
        vi.advanceTimersByTime(1);
      }
      expect(reload).toHaveBeenCalledTimes(1);
      now += wait + 2000;
    }
    expect((await openPage()).reloadForStaleBuild(stale, { now, storage, reload })).toBe(false);
    // Another release, later on.
    reload.mockClear();
    expect((await openPage()).reloadForStaleBuild(stale, { now: now + 60_000, storage, reload })).toBe(true);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('understands the time that the version before saved', async () => {
    const storage = memory();
    const reload = vi.fn();
    storage.setItem(KEY, '1000000');
    expect((await openPage()).reloadForStaleBuild(stale, { now: 1_030_000, storage, reload })).toBe(true);
    expect(reload).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1000);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('never reloads for other errors', async () => {
    const reload = vi.fn();
    expect((await openPage()).reloadForStaleBuild(new Error('boom'), { storage: memory(), reload })).toBe(false);
    expect(reload).not.toHaveBeenCalled();
  });

  it('does not reload under someone who is typing by then', async () => {
    const storage = memory();
    const reload = vi.fn();
    storage.setItem(KEY, JSON.stringify({ tries: 3, at: 1_000_000 }));
    const page = await openPage();
    expect(page.reloadForStaleBuild(stale, { now: 1_001_000, storage, reload })).toBe(true);
    const held = page.loadOrReload(() => Promise.reject(stale));
    const failed = expect(held).rejects.toBe(stale);
    await Promise.resolve();
    await Promise.resolve();
    window.dispatchEvent(new Event('input'));
    vi.advanceTimersByTime(3000);
    await failed;
    expect(reload).not.toHaveBeenCalled();
  });

  it('keeps a page on "Loading" while the reload is on its way, and passes other errors on', async () => {
    const { reloadForStaleBuild, loadOrReload } = await openPage();
    await expect(loadOrReload(async () => 'page')).resolves.toBe('page');
    await expect(loadOrReload(() => Promise.reject(new Error('boom')))).rejects.toThrow('boom');
    reloadForStaleBuild(stale, { storage: memory(), reload: vi.fn() });
    const settled = vi.fn();
    // What the router sees once Vite's event was dealt with: a module that is undefined. A page with a
    // named export then fails to read it; a page with a default export just gets it (29 Dec 2026, 17:53 UTC).
    void loadOrReload(() => Promise.reject(new TypeError("Cannot read properties of undefined (reading 'HomePage')"))).then(settled, settled);
    void loadOrReload(() => Promise.resolve(undefined)).then(settled, settled);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(settled).not.toHaveBeenCalled();
  });

  it('every page that loads on demand goes through it', async () => {
    const { readFileSync, readdirSync } = await import('node:fs');
    const { join } = await import('node:path');
    const src = join(__dirname, '..');
    const direct = (readdirSync(src, { recursive: true }) as string[])
      .filter((f) => /\.tsx?$/.test(f) && !/__tests__|\.test\./.test(f) && !f.endsWith('lazyPage.ts'))
      .filter((f) => /import\s*(React,\s*)?\{[^}]*\blazy\b[^}]*\}\s*from\s*['"]react['"]|React\.lazy\(/.test(readFileSync(join(src, f), 'utf8')));
    expect(direct, "use lazyPage from '@/lib/lazyPage' instead of React's lazy").toEqual([]);
  });
});
