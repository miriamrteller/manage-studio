import { test, type Page, type BrowserContext, type TestInfo } from '@playwright/test';
import { appendFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { WALKED_PATHS } from './journey-routes';

/**
 * Walks the client journeys on the real websites, on a phone, in EN and HE,
 * and writes what it saw to test-results/journeys/results.jsonl (read by
 * scripts/ci/journey-report.mjs). It never fails a test for what it finds: the
 * report is the result.
 *
 * LIVE (*.opalswift.com) — look only. Pages are opened by address or by
 * following the studio's own links; nothing is typed, ticked or submitted, no
 * button is pressed, and invented links ("not-a-real-link") stand in for
 * emailed ones. Live studios are named in JOURNEY_LIVE_STUDIOS.
 *
 * DEV (DEV_HOST, the dev website on the dev database) — the same walk, plus
 * signing in with the seeded .test client logins. Payment stops at the card
 * page: nothing here presses Pay.
 */

const LIVE_STUDIOS = (process.env.JOURNEY_LIVE_STUDIOS ?? '').split(',').map((s) => s.trim()).filter(Boolean);
const DEV_HOST = process.env.DEV_HOST ?? '';
const DEV_STUDIOS = (process.env.JOURNEY_DEV_STUDIOS ?? 'creativeballet,belladance,lensstudio,photographer,velvetbeauty,therapist,artclass')
  .split(',').map((s) => s.trim()).filter(Boolean);
const DEV_PASSWORD = process.env.JOURNEY_DEV_PASSWORD ?? '';
const OUT_DIR = process.env.JOURNEY_OUT ?? join(process.cwd(), 'test-results', 'journeys');

/** Every client page the walk opens (kept in step with src/router.tsx, see journey-routes.ts). */
const CLIENT_PATHS = WALKED_PATHS;

/** Never follow a link that could do something, even a GET. */
const UNSAFE_LINK = /(logout|sign-?out|unsubscribe|delete|cancel|confirm|\/pay\/|token=|#t=|mailto:|tel:|wa\.me|whatsapp)/i;

const CRASH = [/This screen stopped working/i, /המסך הזה הפסיק לעבוד/];
const NOT_FOUND = [/This page doesn't exist/i, /הדף הזה לא קיים/];
const LOADING_ONLY = /^(loading\.*|טוען\.*|…|\.\.\.)$/i;
const RAW_KEY = /(?<![\w./@-])[a-z][a-z0-9_]*(?:\.[a-z0-9_]+){2,}(?![\w/@-])/g;

type Site = { kind: 'live' | 'dev'; studio: string; url: (path: string) => string };

function liveSite(studio: string): Site {
  return { kind: 'live', studio, url: (p) => `https://${studio}.opalswift.com${p}` };
}
function devSite(studio: string): Site {
  return {
    kind: 'dev',
    studio,
    url: (p) => {
      const [path, hash] = p.split('#');
      const sep = path.includes('?') ? '&' : '?';
      return `https://${DEV_HOST}${path}${sep}studio=${studio}${hash ? `#${hash}` : ''}`;
    },
  };
}

function langOf(info: TestInfo): 'en' | 'he' {
  return (info.project.metadata as { lang?: string }).lang === 'he' ? 'he' : 'en';
}

function record(entry: Record<string, unknown>) {
  mkdirSync(OUT_DIR, { recursive: true });
  appendFileSync(join(OUT_DIR, 'results.jsonl'), `${JSON.stringify(entry)}\n`);
}

/** Masks anything that looks like contact details before it reaches a public log. */
function mask(text: string): string {
  return text
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '[email]')
    .replace(/\+?\d[\d\s-]{7,}\d/g, '[phone]');
}

async function prepare(context: BrowserContext, lang: 'en' | 'he') {
  await context.addInitScript((l) => {
    try { if (!localStorage.getItem('language')) localStorage.setItem('language', l); } catch { /* storage off */ }
  }, lang);
}

type Watch = { consoleErrors: string[]; pageErrors: string[]; badResponses: string[] };
function watch(page: Page): Watch {
  const w: Watch = { consoleErrors: [], pageErrors: [], badResponses: [] };
  page.on('console', (m) => { if (m.type() === 'error') w.consoleErrors.push(m.text().slice(0, 160)); });
  page.on('pageerror', (e) => w.pageErrors.push(String(e.message).slice(0, 160)));
  page.on('response', (r) => {
    if (r.status() >= 400) {
      const u = new URL(r.url());
      w.badResponses.push(`${r.status()} ${r.request().method()} ${u.host}${u.pathname}`.slice(0, 160));
    }
  });
  return w;
}

/** Waits until the screen stops showing only "Loading…", up to `maxMs`. Returns how long it took. */
async function settle(page: Page, maxMs: number): Promise<{ ms: number; stuck: boolean }> {
  const start = Date.now();
  await page.waitForLoadState('domcontentloaded').catch(() => {});
  while (Date.now() - start < maxMs) {
    const text = (await page.locator('body').innerText().catch(() => '')).trim();
    const meaningful = text.replace(/\s+/g, ' ');
    const busy = await page.locator('[aria-busy="true"]').count().catch(() => 0);
    if (meaningful.length > 40 && !LOADING_ONLY.test(meaningful) && busy === 0) {
      await page.waitForTimeout(800);
      return { ms: Date.now() - start, stuck: false };
    }
    await page.waitForTimeout(500);
  }
  return { ms: Date.now() - start, stuck: true };
}

async function inspect(page: Page, lang: 'en' | 'he') {
  return page.evaluate(({ lang }) => {
    const body = document.body?.innerText ?? '';
    const heb = (body.match(/[\u0590-\u05FF]/g) ?? []).length;
    const lat = (body.match(/[A-Za-z]/g) ?? []).length;
    const headings = [...document.querySelectorAll('h1,h2')].map((h) => (h as HTMLElement).innerText.trim()).filter(Boolean).slice(0, 4);
    const buttons = [...document.querySelectorAll('button,a[role="button"],input[type="submit"]')]
      .filter((b) => (b as HTMLElement).offsetParent !== null)
      .map((b) => ((b as HTMLElement).innerText || (b as HTMLInputElement).value || b.getAttribute('aria-label') || '').trim())
      .filter(Boolean).slice(0, 8);
    const wide = document.documentElement.scrollWidth - window.innerWidth;
    const small = [...document.querySelectorAll('button, a, input, select')]
      .filter((el) => { const r = (el as HTMLElement).getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.height < 24 && (el as HTMLElement).offsetParent !== null; }).length;
    return {
      body,
      dir: document.documentElement.dir || getComputedStyle(document.body).direction,
      htmlLang: document.documentElement.lang,
      heb, lat, headings, buttons, overflowPx: wide > 1 ? wide : 0, smallTargets: small,
      wrongLanguage: lang === 'he' ? heb < lat * 0.3 && lat > 80 : heb > lat * 0.3 && heb > 80,
      title: document.title,
    };
  }, { lang });
}

async function visit(page: Page, site: Site, path: string, lang: 'en' | 'he', journey: string, w: Watch, opts: { maxMs?: number } = {}) {
  w.consoleErrors.length = 0; w.pageErrors.length = 0; w.badResponses.length = 0;
  let navError = '';
  const resp = await page.goto(site.url(path), { waitUntil: 'domcontentloaded' }).catch((e) => { navError = String(e.message).slice(0, 160); return null; });
  const s = await settle(page, opts.maxMs ?? 20_000);
  return report(page, site, path, lang, journey, w, s, navError || (resp && resp.status() >= 400 ? `HTTP ${resp.status()}` : ''));
}

async function report(page: Page, site: Site, path: string, lang: 'en' | 'he', journey: string, w: Watch, s: { ms: number; stuck: boolean }, navError = '') {
  const i = await inspect(page, lang).catch(() => null);
  const body = i?.body ?? '';
  const rawKeys = [...new Set((body.match(RAW_KEY) ?? []).filter((k) => !/\.(com|co\.il|il|io|dev|app)$/.test(k) && !/^www\./.test(k)))].slice(0, 5);
  const finalPath = (() => { try { const u = new URL(page.url()); return u.pathname + (u.hash ? '#…' : ''); } catch { return ''; } })();
  const problems: string[] = [];
  if (navError) problems.push(`opening failed: ${navError}`);
  if (s.stuck) problems.push(`still loading after ${Math.round(s.ms / 1000)}s`);
  if (CRASH.some((r) => r.test(body))) problems.push('crash screen');
  if (NOT_FOUND.some((r) => r.test(body)) && !path.includes('not-a-real')) problems.push('not-found page');
  if (rawKeys.length) problems.push(`untranslated keys: ${rawKeys.join(', ')}`);
  if (i?.overflowPx) problems.push(`page wider than phone by ${i.overflowPx}px`);
  if (i?.wrongLanguage) problems.push(`mostly ${lang === 'he' ? 'English on the Hebrew' : 'Hebrew on the English'} screen`);
  if (lang === 'he' && i && i.dir !== 'rtl') problems.push(`direction ${i.dir || 'ltr'} on Hebrew`);
  if (w.pageErrors.length) problems.push(`script errors: ${[...new Set(w.pageErrors)].slice(0, 2).join(' | ')}`);
  const bad = [...new Set(w.badResponses.filter((r) => !/sentry|google-analytics|favicon|clarity|posthog/i.test(r)))];
  if (bad.length) problems.push(`failed requests: ${bad.slice(0, 3).join(' | ')}`);
  record({
    kind: site.kind, studio: site.kind === 'live' ? site.studio : site.studio, lang, journey, path, finalPath,
    ms: s.ms, problems,
    headings: (i?.headings ?? []).map(mask), buttons: (i?.buttons ?? []).map(mask),
    smallTargets: i?.smallTargets ?? 0, consoleErrors: [...new Set(w.consoleErrors)].slice(0, 2).map(mask),
  });
  return { body, finalPath, problems };
}

/** Same-studio links on the home page, safe to open (GET, nothing done). */
async function studioLinks(page: Page, site: Site): Promise<string[]> {
  const base = new URL(site.url('/'));
  const hrefs = await page.locator('a[href]').evaluateAll((as) => as.map((a) => (a as HTMLAnchorElement).href));
  const paths = new Set<string>();
  for (const h of hrefs) {
    try {
      const u = new URL(h);
      if (u.host !== base.host || UNSAFE_LINK.test(h)) continue;
      u.searchParams.delete('studio'); u.searchParams.delete('lang');
      const p = u.pathname + (u.search && u.search !== '?' ? u.search : '');
      if (!CLIENT_PATHS.includes(p)) paths.add(p);
    } catch { /* not a link */ }
  }
  return [...paths].slice(0, 12);
}

async function throttle(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Network.enable');
  // Roughly a weak 3G signal: 400 ms round trip, 50 KB/s down.
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 400, downloadThroughput: 50 * 1024, uploadThroughput: 25 * 1024 });
}

const sites: Site[] = [
  ...LIVE_STUDIOS.map(liveSite),
  ...(DEV_HOST ? DEV_STUDIOS.map(devSite) : []),
];

for (const site of sites) {
  test.describe(`${site.kind} ${site.studio}`, () => {
    test('every client page, signed out', async ({ page, context }, info) => {
      const lang = langOf(info);
      await prepare(context, lang);
      const w = watch(page);
      for (const path of CLIENT_PATHS) await visit(page, site, path, lang, 'open page', w);
      await page.goto(site.url('/')).catch(() => {});
      await settle(page, 20_000);
      for (const path of await studioLinks(page, site)) await visit(page, site, path, lang, 'studio link', w);
    });

    test('reload and back halfway', async ({ page, context }, info) => {
      const lang = langOf(info);
      await prepare(context, lang);
      const w = watch(page);
      for (const path of ['/book', '/classes', '/inquire', '/signup', '/login']) {
        await visit(page, site, path, lang, 'before reload', w);
        w.consoleErrors.length = 0; w.pageErrors.length = 0; w.badResponses.length = 0;
        await page.reload({ waitUntil: 'domcontentloaded' }).catch(() => {});
        await report(page, site, path, lang, 'after reload', w, await settle(page, 20_000));
      }
      await visit(page, site, '/', lang, 'back: home', w);
      await visit(page, site, '/book', lang, 'back: book', w);
      w.consoleErrors.length = 0; w.pageErrors.length = 0; w.badResponses.length = 0;
      await page.goBack({ waitUntil: 'domcontentloaded' }).catch(() => {});
      await report(page, site, '/ (after back)', lang, 'back to home', w, await settle(page, 20_000));
    });

    test('slow connection', async ({ page, context }, info) => {
      test.skip(langOf(info) === 'he' && site.kind === 'dev', 'slow walk once per dev studio');
      const lang = langOf(info);
      await prepare(context, lang);
      await throttle(page);
      const w = watch(page);
      for (const path of ['/', '/book', '/login', '/signup']) await visit(page, site, path, lang, 'slow 3G', w, { maxMs: 60_000 });
    });

    if (site.kind === 'dev') {
      test('client signs in with password and opens own page', async ({ page, context }, info) => {
        test.skip(!DEV_PASSWORD, 'no dev password given');
        const lang = langOf(info);
        await prepare(context, lang);
        const w = watch(page);
        const email = site.studio === 'creativeballet' ? 'parent@ballet.test' : `client@${devClientDomain(site.studio)}.test`;
        await visit(page, site, '/login', lang, 'sign in: login page', w);
        await signInWithPassword(page, email, DEV_PASSWORD);
        w.consoleErrors.length = 0; w.pageErrors.length = 0; w.badResponses.length = 0;
        const s = await settle(page, 25_000);
        await report(page, site, '/login → after sign-in', lang, 'sign in: after', w, s);
        for (const path of ['/dashboard', '/dashboard/portal', '/dashboard/portal?tab=details', '/book', '/classes', '/shop']) {
          await visit(page, site, path, lang, 'signed in', w);
        }
        await page.reload().catch(() => {});
        await report(page, site, '(reload signed in)', lang, 'signed in: reload', w, await settle(page, 20_000));
      });
    }
  });
}

function devClientDomain(studio: string): string {
  return ({ belladance: 'ballet', lensstudio: 'photo', velvetbeauty: 'beauty' } as Record<string, string>)[studio] ?? studio;
}

/** Fills the studio sign-in page's password route, whatever it is called on screen. */
async function signInWithPassword(page: Page, email: string, password: string) {
  const emailBox = page.locator('input[type="email"], input[name="email"], input[autocomplete="email"]').first();
  await emailBox.fill(email).catch(() => {});
  let pass = page.locator('input[type="password"]').first();
  if (!(await pass.isVisible().catch(() => false))) {
    const toggle = page.getByRole('button', { name: /password|סיסמה/i }).first();
    if (await toggle.isVisible().catch(() => false)) await toggle.click().catch(() => {});
    else await page.getByRole('link', { name: /password|סיסמה/i }).first().click().catch(() => {});
    pass = page.locator('input[type="password"]').first();
  }
  await pass.fill(password).catch(() => {});
  await pass.press('Enter').catch(() => {});
}
