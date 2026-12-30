/**
 * Slow opening (29 Dec 2026): the wording and the page's own code only started downloading after
 * the main script had run. They now start with it, and the page picks the same language as the app.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { lazy, Suspense } from 'react';
import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { addStartupHints, chosenLanguageScript, reopenFile, REOPEN_FILE, reopenAddress, reopenScript, wordingFiles } from '../../scripts/startupPreload';
import { lazyPage, preloadPages } from '../lib/lazyPage';

const FILES = { en: '/assets/bundles.en-1.js', he: '/assets/bundles.he-2.js' };

const asked = () => [...document.querySelectorAll('link[rel="modulepreload"]')].map((l) => l.getAttribute('href'));
const run = (code: string) => new Function(code)();

afterEach(() => {
  document.querySelectorAll('link[rel="modulepreload"]').forEach((el) => el.remove());
  delete (window as { __studio?: unknown }).__studio;
  localStorage.clear();
  window.history.replaceState(null, '', '/');
});

/** The page's own question about the studio, answered with a studio in this language (null: no answer). */
async function openPage({ lang, saved, studio }: { lang?: string; saved?: string; studio?: string | null }) {
  if (lang) window.history.replaceState(null, '', `/login?lang=${lang}`);
  if (saved) localStorage.setItem('language', saved);
  if (studio !== undefined) {
    const asked = Promise.resolve(studio === null ? null : [{ id: '1', language_default: studio }]);
    Object.assign(window, { __studio: { site: 's', asked } });
  }
  run(chosenLanguageScript(FILES));
  const early = asked();
  await new Promise((resolve) => setTimeout(resolve, 0));
  return { early, all: asked() };
}

describe('the wording that is fetched early', () => {
  it.each([
    ['a ?lang= link', { lang: 'he', saved: 'en', studio: 'en' }, FILES.he],
    ["this browser's last choice", { saved: 'he', studio: 'en' }, FILES.he],
    ["English on OpalSwift's own address", {}, FILES.en],
  ])('%s is known at once', async (_name, visit, file) => {
    expect(await openPage(visit)).toEqual({ early: [file], all: [file] });
  });

  it.each([
    ["a new visitor gets the studio's language", { studio: 'he' }, FILES.he],
    ['English when the studio is not known', { studio: null }, FILES.en],
    ['an unknown language is ignored', { lang: 'xx', saved: 'constructor', studio: 'zz' }, FILES.en],
  ])('%s, once, when the database has answered', async (_name, visit, file) => {
    expect(await openPage(visit)).toEqual({ early: [], all: [file] });
  });
});

describe('the built page', () => {
  it('finds the wording files in the build and puts the hints before the stylesheet', () => {
    const files = wordingFiles({
      a: { type: 'chunk', fileName: 'assets/bundles.en-1.js', facadeModuleId: '/x/apps/web/src/i18n/bundles.en.ts' },
      b: { type: 'chunk', fileName: 'assets/bundles.he-2.js', facadeModuleId: 'C:\\x\\src\\i18n\\bundles.he.ts' },
      c: { type: 'chunk', fileName: 'assets/bundles-3.js', facadeModuleId: '/x/src/i18n/bundles.ts' },
      d: { type: 'asset', fileName: 'assets/x.css' },
    });
    expect(files).toEqual(FILES);
    const html = addStartupHints(
      '<head><meta charset="UTF-8" /><meta name="viewport" content="x" /><link rel="stylesheet" href="/a.css"></head><body><div id="root"></div></body>',
      files,
      'https://p.supabase.co/',
    );
    expect(html.indexOf('bundles.he-2.js')).toBeLessThan(html.indexOf('<link rel="stylesheet"'));
    expect(html).toContain('<link rel="preconnect" href="https://p.supabase.co" crossorigin>');
  });
});

// Blank page during a release (29 Dec 2026, 09:46 UTC): the page was new and its files not there yet.
describe('a startup file that does not load', () => {
  const reload = vi.fn();
  beforeEach(() => {
    vi.useFakeTimers();
    sessionStorage.clear();
    reload.mockClear();
    delete (window as { __appStarted?: boolean }).__appStarted;
  });
  afterEach(() => {
    vi.useRealTimers();
    delete (window as { __appStarted?: boolean }).__appStarted;
  });

  /** Opens the page (a fresh set of listeners each time) and says a file of this kind failed. */
  function openAndFail(tag: string, attributes: Record<string, string>) {
    const listeners: ((e: { target: unknown }) => void)[] = [];
    new Function('addEventListener', 'location', reopenScript([1000, 2000]))(
      (_type: string, listener: (e: { target: unknown }) => void) => listeners.push(listener),
      { reload, origin: window.location.origin },
    );
    const el = Object.assign(document.createElement(tag), attributes);
    listeners.forEach((listener) => { listener({ target: el }); listener({ target: el }); });
  }

  it('opens the page again after a moment, a few times, then stops', async () => {
    openAndFail('script', { type: 'module' });
    await vi.advanceTimersByTimeAsync(999);
    expect(reload).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(reload).toHaveBeenCalledTimes(1);
    openAndFail('link', { rel: 'stylesheet' });
    await vi.advanceTimersByTimeAsync(2000);
    expect(reload).toHaveBeenCalledTimes(2);
    openAndFail('script', { type: 'module' });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(reload).toHaveBeenCalledTimes(2);
  });

  // Example studios that stayed blank (29 Dec 2026, 14:48 UTC): the browser had kept a wrong file.
  it('first asks for its own files again without the copies the browser kept', async () => {
    const asked = vi.fn((_url: string, _options: RequestInit) => Promise.resolve(new Response('')));
    vi.stubGlobal('fetch', asked);
    document.head.insertAdjacentHTML('beforeend', '<link rel="modulepreload" href="/assets/a.js"><link rel="modulepreload" href="https://elsewhere.example/b.js">');
    openAndFail('script', { type: 'module' });
    await vi.advanceTimersByTimeAsync(1000);
    expect(asked.mock.calls).toEqual([[`${window.location.origin}/assets/a.js`, { cache: 'reload' }]]);
    expect(reload).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
  });

  it('opens the page again even when those files never answer', async () => {
    vi.stubGlobal('fetch', () => new Promise(() => {}));
    document.head.insertAdjacentHTML('beforeend', '<link rel="modulepreload" href="/assets/a.js">');
    openAndFail('script', { type: 'module' });
    await vi.advanceTimersByTimeAsync(1000);
    expect(reload).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(8000);
    expect(reload).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
  });

  it('leaves pictures, early hints and a running app alone', () => {
    openAndFail('img', {});
    openAndFail('link', { rel: 'modulepreload' });
    (window as { __appStarted?: boolean }).__appStarted = true;
    openAndFail('script', { type: 'module' });
    vi.advanceTimersByTime(60_000);
    expect(reload).not.toHaveBeenCalled();
  });
});

// The website's example studios stayed blank in the same way (29 Dec 2026, 10:25 UTC).
describe('an example studio on the website', () => {
  it('has the same watcher as a file of its own, before its scripts and stylesheet', () => {
    const files: { fileName: string; source: string }[] = [];
    const plugin = reopenFile();
    plugin.generateBundle.call({ emitFile: (file) => { files.push(file); return ''; } });
    expect(files).toEqual([{ type: 'asset', fileName: REOPEN_FILE, source: reopenScript() }]);
    const page = '<head><meta name="viewport" content="x" /><script type="module" src="./assets/a.js"></script><link rel="stylesheet" href="./assets/a.css"></head>';
    const html = plugin.transformIndexHtml.handler(page, { bundle: {} });
    expect(reopenAddress()).toMatch(/^\.\/reopen\.js\?v=[0-9a-f]{10}$/);
    expect(html.indexOf(`<script src="${reopenAddress()}"></script>`)).toBeGreaterThan(0);
    expect(html.indexOf(REOPEN_FILE)).toBeLessThan(html.indexOf('./assets/a.js'));
  });

  it('every page that starts the app stops watching once it runs, and reloads for files a release took away', () => {
    for (const starter of ['main.tsx', 'demo/main.tsx']) {
      const code = readFileSync(join(__dirname, '..', starter), 'utf8');
      expect(code, starter).toContain('.__appStarted = true');
      expect(code, starter).toContain('installStaleBuildReload()');
    }
  });
});

describe('the example studios\' files', () => {
  it('are at a new address in every release, so a kept wrong copy is never used again', () => {
    const config = readFileSync(join(__dirname, '../../vite.config.ts'), 'utf8');
    expect(config).toMatch(/DEMO_MODE \? \{ outDir: [^}]*assetsDir: `assets\/\$\{releaseSha\(\)\.slice\(0, 10\)/);
  });
});

describe('preloadPages', () => {
  it('starts the page inside its guards, once per file, and never throws', async () => {
    const load = vi.fn(async () => ({ default: () => null }));
    const Page = lazyPage(load);
    const Broken = lazyPage(() => Promise.reject(new Error('offline')));
    const Plain = lazy(async () => ({ default: () => null }));
    const Guard = ({ children }: { children: React.ReactNode }) => <>{children}</>;
    await preloadPages(<Guard><Page /></Guard>);
    await preloadPages(<Guard><Broken /><Plain /><p>text</p></Guard>);
    await preloadPages(null);
    expect(load).toHaveBeenCalledTimes(1);
  });
});

// Every page showed the loading circle for at least 0.3 seconds, even with its file already here.
describe('a page whose file is already here', () => {
  const circle = vi.fn(() => <p>loading</p>);
  const Circle = () => circle();
  const draw = (Page: React.ComponentType) => render(<Suspense fallback={<Circle />}><Page /></Suspense>);
  beforeEach(() => void circle.mockClear());

  it('is drawn at once, without the loading circle', async () => {
    const load = vi.fn(async () => ({ default: () => <p>page</p> }));
    const Page = lazyPage(load);
    await Page.preload();
    draw(Page);
    expect(screen.getByText('page')).toBeInTheDocument();
    expect(circle).not.toHaveBeenCalled();
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('is asked for again when the early download failed, with the circle until it is in', async () => {
    const load = vi.fn<() => Promise<{ default: () => React.ReactNode }>>()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue({ default: () => <p>page</p> });
    const Page = lazyPage(load);
    await Page.preload();
    await act(async () => void draw(Page));
    expect(circle).toHaveBeenCalled();
    expect(await screen.findByText('page')).toBeInTheDocument();
    expect(load).toHaveBeenCalledTimes(2);
  });
});
