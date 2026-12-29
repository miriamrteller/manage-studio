import { sessionStore } from '@/lib/browserStorage';
/**
 * After a release, a page opened before it still asks for the old build's files, which no longer
 * exist ("Failed to fetch dynamically imported module"). Reloading picks up the new build.
 *
 * While a release is going out it takes some seconds until every file has arrived everywhere, so one
 * reload can be too early (29 Dec 2026, 16:31 UTC: for about 25 seconds the website's example studios
 * opened on "Something went wrong"). So it waits a little longer each time, as reopenScript does for
 * the files the page starts with. A real outage can't loop: after the last try the error page shows.
 */
const KEY = 'opalswift:stale-build-reload-at';
/** Tries that follow each other within this time belong together. */
const SAME_RELEASE_MS = 60_000;
export const STALE_RELOAD_WAITS_MS = [0, 1000, 2000, 3000, 5000, 8000, 13000];

/** A reload is on its way in this page: what still fails to load until then is not an error. */
let planned = false;
const givenUp: Array<() => void> = [];

export function isStaleBuildError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error ?? '');
  return /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Loading chunk \d+ failed|Unable to preload CSS/i.test(
    message,
  );
}

function triesSoFar(saved: string | null, now: number): number {
  const last: unknown = JSON.parse(saved ?? 'null');
  // Until 29 Dec 2026 only the time was saved.
  if (typeof last === 'number') return now - last < SAME_RELEASE_MS ? 1 : 0;
  const { tries = 0, at = 0 } = (last ?? {}) as { tries?: number; at?: number };
  return now - at < SAME_RELEASE_MS ? tries : 0;
}

/** Plans a reload of the page for a stale-build error. Returns true when one is on its way. */
export function reloadForStaleBuild(
  error: unknown,
  {
    now = Date.now(),
    storage = sessionStore as Pick<Storage, 'getItem' | 'setItem'> | null,
    reload = () => window.location.reload(),
  } = {},
): boolean {
  if (!isStaleBuildError(error)) return false;
  if (planned) return true;
  let tries = 0;
  try {
    tries = triesSoFar(storage?.getItem(KEY) ?? null, now);
    if (tries >= STALE_RELOAD_WAITS_MS.length) return false;
    storage?.setItem(KEY, JSON.stringify({ tries: tries + 1, at: now }));
  } catch {
    // No storage: still reload once; the error page shows if it happens again.
  }
  planned = true;
  const wait = STALE_RELOAD_WAITS_MS[tries];
  if (!wait) {
    reload();
    return true;
  }
  // Someone who went on to another page and is typing there keeps what they typed.
  let typed = false;
  const onInput = () => { typed = true; };
  window.addEventListener('input', onInput, true);
  window.setTimeout(() => {
    window.removeEventListener('input', onInput, true);
    if (!typed) {
      reload();
      return;
    }
    planned = false;
    givenUp.splice(0).forEach((fail) => fail());
  }, wait);
  return true;
}

/**
 * Loads a file of this build. When it isn't there and the page is about to reload for it, the answer
 * is held back, so the page stays on "Loading" until then instead of showing an error.
 *
 * Once vite:preloadError was dealt with, Vite lets the import go on without a module: it answers
 * `undefined`, or fails with an error of its own where the caller reads from it. Both are held back.
 */
export function loadOrReload<T>(load: () => Promise<T>): Promise<T> {
  const held = (error: unknown) => new Promise<never>((_, reject) => givenUp.push(() => reject(error)));
  return load().then(
    (loaded) => (loaded === undefined && planned ? held(new Error('This page could not be loaded')) : loaded),
    (error: unknown) => {
      if (!planned && !reloadForStaleBuild(error)) throw error;
      return held(error);
    },
  );
}

/** Vite fires this when a lazy page's file can't be loaded. */
export function installStaleBuildReload(): void {
  if (typeof window === 'undefined') return;
  window.addEventListener('vite:preloadError', (event) => {
    const payload = (event as Event & { payload?: unknown }).payload;
    if (reloadForStaleBuild(payload)) event.preventDefault();
  });
}
