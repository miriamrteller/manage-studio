/**
 * Slow opening (29 Dec 2026): the wording and the page's own code only started downloading after
 * the main script had run. They now start with it, and the page picks the same language as the app.
 */
import { lazy } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { addStartupHints, chosenLanguageScript, STUDIO_LANGUAGE_SCRIPT, wordingFiles } from '../../scripts/startupPreload';
import { pageStudioTag, PAGE_STUDIO_ID } from '../lib/pageStudio';
import { lazyPage, preloadPages } from '../lib/lazyPage';

const FILES = { en: '/assets/bundles.en-1.js', he: '/assets/bundles.he-2.js' };

const asked = () => [...document.querySelectorAll('link[rel="modulepreload"]')].map((l) => l.getAttribute('href'));
const run = (code: string) => new Function(code)();

afterEach(() => {
  document.querySelectorAll(`link[rel="modulepreload"], #${PAGE_STUDIO_ID}`).forEach((el) => el.remove());
  localStorage.clear();
  window.history.replaceState(null, '', '/');
});

function openPage({ lang, saved, studio }: { lang?: string; saved?: string; studio?: string }) {
  if (lang) window.history.replaceState(null, '', `/login?lang=${lang}`);
  if (saved) localStorage.setItem('language', saved);
  run(chosenLanguageScript(FILES));
  const early = asked();
  if (studio) document.head.insertAdjacentHTML('beforeend', pageStudioTag('s', { id: '1', language_default: studio }));
  run(STUDIO_LANGUAGE_SCRIPT);
  return { early, all: asked() };
}

describe('the wording that is fetched early', () => {
  it.each([
    ['a ?lang= link', { lang: 'he', saved: 'en', studio: 'en' }, FILES.he],
    ["this browser's last choice", { saved: 'he', studio: 'en' }, FILES.he],
  ])('%s is known at once', (_name, visit, file) => {
    expect(openPage(visit)).toEqual({ early: [file], all: [file] });
  });

  it.each([
    ["a new visitor gets the studio's language", { studio: 'he' }, FILES.he],
    ['English when there is no studio', {}, FILES.en],
    ['an unknown language is ignored', { lang: 'xx', saved: 'constructor', studio: 'zz' }, FILES.en],
  ])('%s, once, when the page is in', (_name, visit, file) => {
    expect(openPage(visit)).toEqual({ early: [], all: [file] });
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
    expect(html.indexOf('bundles.he-2.js')).toBeLessThan(html.indexOf('stylesheet'));
    expect(html).toContain('<link rel="preconnect" href="https://p.supabase.co" crossorigin>');
    expect(html).toContain(`<script>${STUDIO_LANGUAGE_SCRIPT}</script>\n  </body>`);
  });
});

describe('preloadPages', () => {
  it('starts the page inside its guards, once per file, and never throws', async () => {
    const load = vi.fn(async () => ({ default: () => null }));
    const Page = lazyPage(load);
    const Broken = lazyPage(() => Promise.reject(new Error('offline')));
    const Plain = lazy(async () => ({ default: () => null }));
    const Guard = ({ children }: { children: React.ReactNode }) => <>{children}</>;
    preloadPages(<Guard><Page /></Guard>);
    preloadPages(<Guard><Broken /><Plain /><p>text</p></Guard>);
    preloadPages(null);
    await Promise.resolve();
    expect(load).toHaveBeenCalledTimes(1);
  });
});
