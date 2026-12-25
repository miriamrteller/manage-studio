import { test, type Page, type BrowserContext, type TestInfo } from '@playwright/test';
import { appendFileSync, mkdirSync, openSync, closeSync, readFileSync, writeFileSync, existsSync, unlinkSync } from 'node:fs';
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
/**
 * Hard cap on pages opened by the whole run (all workers share one counter file). Every page
 * opened is a request to the studio Worker, and Cloudflare's daily limit is shared by live and
 * dev: on 24 Dec 2026 repeated walks used it up and the live sites went down.
 */
const MAX_PAGES = Number(process.env.JOURNEY_MAX_PAGES ?? '300');

/** Every client page the walk opens (kept in step with src/router.tsx, see journey-routes.ts). */
const CLIENT_PATHS = WALKED_PATHS;

/** Never follow a link that could do something, even a GET. */
const UNSAFE_LINK = /(logout|sign-?out|unsubscribe|delete|cancel|confirm|\/pay\/|token=|#t=|mailto:|tel:|wa\.me|whatsapp)/i;

const CRASH = [/This screen stopped working/i, /המסך הזה הפסיק לעבוד/];
const NOT_FOUND = [/This page doesn't exist/i, /הדף הזה לא קיים/, /^Page not found$/m, /^הדף לא נמצא$/m];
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

/** Takes one page from the shared budget; false when the run has used it all. */
function takePage(): boolean {
  mkdirSync(OUT_DIR, { recursive: true });
  const file = join(OUT_DIR, 'pages-opened');
  const lock = `${file}.lock`;
  for (let i = 0; i < 200; i++) {
    try {
      closeSync(openSync(lock, 'wx'));
      try {
        const used = existsSync(file) ? Number(readFileSync(file, 'utf8')) || 0 : 0;
        if (used >= MAX_PAGES) return false;
        writeFileSync(file, String(used + 1));
        return true;
      } finally { unlinkSync(lock); }
    } catch { /* another worker holds the lock */ }
    const until = Date.now() + 10; while (Date.now() < until) { /* wait */ }
  }
  return false;
}

function record(entry: Record<string, unknown>) {
  mkdirSync(OUT_DIR, { recursive: true });
  appendFileSync(join(OUT_DIR, 'results.jsonl'), `${JSON.stringify(entry)}\n`);
}

/** What a stopped form shows: each field (label, empty or filled, invalid) and each button (disabled or not). */
async function formState(page: Page): Promise<string> {
  return page.evaluate(() => {
    const vis = (e: Element) => (e as HTMLElement).offsetParent !== null;
    const label = (e: Element) => {
      const id = e.getAttribute('id');
      const l = (id && document.querySelector(`label[for="${CSS.escape(id)}"]`)?.textContent) || e.getAttribute('aria-label') || e.getAttribute('name') || e.getAttribute('placeholder') || e.tagName;
      return l.trim().slice(0, 30);
    };
    const fields = [...document.querySelectorAll('input, textarea, select, [role="radiogroup"], [role="combobox"]')].filter(vis)
      .filter((e) => !['hidden', 'submit', 'button'].includes((e as HTMLInputElement).type))
      .map((e) => {
        const el = e as HTMLInputElement;
        const v = el.type === 'checkbox' || el.type === 'radio' ? (el.checked ? 'on' : 'off') : el.value ? 'filled' : 'EMPTY';
        return `${label(e)}=${v}${el.required || e.getAttribute('aria-required') === 'true' ? '*' : ''}${e.getAttribute('aria-invalid') === 'true' ? '!' : ''}`;
      });
    const buttons = [...document.querySelectorAll('button, [role="button"], input[type="submit"]')].filter(vis)
      .map((b) => `${((b as HTMLElement).innerText || b.getAttribute('aria-label') || '').trim().slice(0, 24)}${(b as HTMLButtonElement).disabled || b.getAttribute('aria-disabled') === 'true' ? '(off)' : ''}`)
      .filter((t) => t && !/^(Change studio|☰)/.test(t));
    const alerts = [...document.querySelectorAll('[role="alert"], .text-destructive')].filter(vis).map((a) => (a as HTMLElement).innerText.trim()).filter(Boolean);
    return `fields: ${fields.join(', ')} | buttons: ${buttons.join(', ')}${alerts.length ? ` | messages: ${alerts.join(' / ')}` : ''}`;
  }).catch(() => '');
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
  page.on('response', async (r) => {
    if (r.status() >= 400) {
      const u = new URL(r.url());
      const why = /supabase\.co$/.test(u.host) ? ` ${mask((await r.text().catch(() => '')).replace(/\s+/g, ' ')).slice(0, 140)}` : '';
      w.badResponses.push(`${r.status()} ${r.request().method()} ${u.host}${u.pathname}${why}`.slice(0, 300));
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
    const busy = (await page.locator('[aria-busy="true"]:visible').count().catch(() => 0))
      + (await page.getByText(/^(Loading\.*|טוען\.*|Loading .*…|טוען .*…)$/).filter({ visible: true }).count().catch(() => 0));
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

async function visit(page: Page, site: Site, path: string, lang: 'en' | 'he', journey: string, w: Watch, opts: { maxMs?: number; keepHistory?: boolean } = {}) {
  // A blank page first, so late answers from the last screen aren't counted against this one.
  test.skip(!takePage(), `page budget of ${MAX_PAGES} used`);
  if (!opts.keepHistory) await page.goto('about:blank').catch(() => {});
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
  // Turnstile's own 401 is how its challenge works; an invented link is meant to be refused.
  const bad = [...new Set(w.badResponses.filter((r) => !/sentry|google-analytics|favicon|clarity|posthog|challenges\.cloudflare\.com/i.test(r))
    .filter((r) => !(path.includes('not-a-real') && /^4\d\d POST .*\/functions\/v1\//.test(r))))];
  if (bad.length) problems.push(`failed requests: ${bad.slice(0, 3).join(' | ')}`);
  record({
    kind: site.kind, studio: site.kind === 'live' ? site.studio : site.studio, lang, journey, path, finalPath,
    ms: s.ms, problems,
    headings: (i?.headings ?? []).map(mask), buttons: (i?.buttons ?? []).map(mask),
    text: mask(body.replace(/\s+/g, ' ').trim()).slice(0, 220),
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
        test.skip(!takePage(), `page budget of ${MAX_PAGES} used`);
        await page.reload({ waitUntil: 'domcontentloaded' }).catch(() => {});
        await report(page, site, path, lang, 'after reload', w, await settle(page, 20_000));
      }
      await visit(page, site, '/', lang, 'back: home', w);
      await visit(page, site, '/book', lang, 'back: book', w, { keepHistory: true });
      w.consoleErrors.length = 0; w.pageErrors.length = 0; w.badResponses.length = 0;
      await page.goBack({ waitUntil: 'domcontentloaded' }).catch(() => {});
      await report(page, site, '/ (after back)', lang, 'back to home', w, await settle(page, 20_000));
    });

    test('slow connection', async ({ page, context }, info) => {
      test.skip(site.kind === 'live' || langOf(info) === 'he', 'slow walk once per dev studio, never on live');
      const lang = langOf(info);
      await prepare(context, lang);
      await throttle(page);
      const w = watch(page);
      for (const path of ['/', '/book', '/login', '/signup']) await visit(page, site, path, lang, 'slow 3G', w, { maxMs: 60_000 });
    });

    if (site.kind === 'dev') {
      for (const [journey, start] of [['enquiry form', '/inquire'], ['booking or package to the pay step', '/book'], ['class enrolment to the pay step', '/classes'], ['free trial', '/trial'], ['sign up', '/signup']] as const) {
        test(`new client: ${journey}`, async ({ page, context }, info) => {
          const lang = langOf(info);
          // Dev allows only a few sign-in emails an hour, so sign-up runs once per studio.
          test.skip(start === '/signup' && lang !== (DEV_STUDIOS.indexOf(site.studio) % 2 === 0 ? 'en' : 'he'), 'sign-up once per studio');
          await prepare(context, lang);
          const w = watch(page);
          const first = await visit(page, site, start, lang, journey, w);
          if (first.finalPath !== start) return; // this studio doesn't offer it
          await goForward(page, site, lang, journey, w);
        });
      }

      test('client signs in with password and opens own page', async ({ page, context }, info) => {
        test.skip(!DEV_PASSWORD, 'no dev password given');
        // One login can't be in two languages at the same moment, so each studio's client is
        // walked in one language, alternating, and both languages are covered across studios.
        const lang = langOf(info);
        test.skip(lang !== (DEV_STUDIOS.indexOf(site.studio) % 2 === 0 ? 'he' : 'en'), 'this studio is walked signed in the other language');
        await prepare(context, lang);
        const w = watch(page);
        const email = site.studio === 'creativeballet' ? 'parent@ballet.test' : `client@${devClientDomain(site.studio)}.test`;
        await visit(page, site, '/login', lang, 'sign in: login page', w);
        await signInWithPassword(page, email, DEV_PASSWORD);
        w.consoleErrors.length = 0; w.pageErrors.length = 0; w.badResponses.length = 0;
        const t0 = Date.now();
        await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 25_000 }).catch(() => {});
        const s = await settle(page, 25_000);
        s.ms += Date.now() - t0;
        if (new URL(page.url()).pathname.startsWith('/login')) s.stuck = true;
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

/** Forward buttons a client presses, in EN and HE. */
const FORWARD = /^(continue|next|book|request|send|submit|enrol|enroll|sign up|create( my)? account|get started|choose|select|reserve|book now|המשך|הבא|הזמנ|שליחה|שלח|הרשמ|יצירת חשבון|בחירה|בחר|לקביעת)/i;
/** Where a journey stops: the step that would take or ask for money. */
const PAY = /(^|\s)(pay|pay now|go to payment|לתשלום|תשלום|שלם)(\s|$|₪)/i;

/**
 * Goes forward through a dev journey the way a client would: fills what is empty with
 * test values, ticks what must be ticked, presses the main forward button, up to `max`
 * screens. Stops in front of anything that pays, or on a card page. Every screen is recorded.
 */
async function goForward(page: Page, site: Site, lang: 'en' | 'he', journey: string, w: Watch, max = 8) {
  const stamp = `${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`;
  for (let step = 1; step <= max; step++) {
    const here = new URL(page.url());
    if (/takbull|ypay|upay|grow|meshulam|stripe|paypal/i.test(here.host) || await page.locator('iframe[src*="takbull"], iframe[src*="ypay"], iframe[src*="upay"], input[autocomplete="cc-number"]').count()) {
      record({ kind: site.kind, studio: site.studio, lang, journey, path: `step ${step}`, finalPath: here.pathname, ms: 0, problems: [], headings: ['card page reached (stopped)'], buttons: [], text: '', smallTargets: 0, consoleErrors: [] });
      return 'card page';
    }
    await fillEmpty(page, stamp);
    const buttons = page.locator('button:visible, a[role="button"]:visible, input[type="submit"]:visible');
    const n = await buttons.count();
    let pay = false; let target: ReturnType<typeof buttons.nth> | null = null;
    for (let k = n - 1; k >= 0; k--) {
      const b = buttons.nth(k);
      const label = ((await b.innerText().catch(() => '')) || (await b.getAttribute('value').catch(() => '')) || '').trim();
      if (!label || (await b.isDisabled().catch(() => false))) continue;
      if (PAY.test(label)) { pay = true; break; }
      if (FORWARD.test(label)) { target = b; break; }
    }
    if (pay) {
      await report(page, site, `step ${step} (Pay button reached, not pressed)`, lang, journey, w, { ms: 0, stuck: false });
      return 'pay button';
    }
    if (!target) {
      // A card or list to pick from: press the first offer-like link on screen.
      const pick = page.locator('main a[href*="/book/"]:visible, main a[href*="enrol"]:visible, main [role="radio"]:visible, main button[aria-pressed="false"]:visible').first();
      if (await pick.count()) target = pick; else {
        const alerts = (await page.locator('[role="alert"]:visible, [aria-invalid="true"]:visible').allInnerTexts().catch(() => [])).join(' / ').slice(0, 160);
        await report(page, site, `step ${step} (no way forward found${alerts ? `: ${mask(alerts)}` : ''})`, lang, journey, w, { ms: 0, stuck: false });
        await noteForm(page, site, lang, journey, step);
        return 'stopped';
      }
    }
    if (!takePage()) return 'page budget used';
    w.consoleErrors.length = 0; w.pageErrors.length = 0; w.badResponses.length = 0;
    await target.click({ timeout: 10_000 }).catch(() => {});
    const s = await settle(page, 25_000);
    const r = await report(page, site, `step ${step}`, lang, journey, w, s);
    if (r.problems.length && step > 1) { await noteForm(page, site, lang, journey, step); return 'problem'; }
  }
  await noteForm(page, site, lang, journey, max);
  return 'max steps';
}

async function noteForm(page: Page, site: Site, lang: string, journey: string, step: number) {
  record({ kind: site.kind, studio: site.studio, lang, journey, path: `step ${step} form`, finalPath: new URL(page.url()).pathname, ms: 0,
    problems: [], headings: [], buttons: [], text: mask(await formState(page)).slice(0, 600), smallTargets: 0, consoleErrors: [] });
}

async function fillEmpty(page: Page, stamp: string) {
  // One choice in every group that has none yet (radios, chips).
  for (const group of await page.locator('[role="radiogroup"]:visible').all()) {
    if (await group.locator('[aria-checked="true"], input:checked').count()) continue;
    await group.locator('[role="radio"], input[type="radio"]').first().click().catch(() => {});
  }
  const names = await page.locator('input[type="radio"]:visible').evaluateAll((rs) => [...new Set(rs.map((r) => (r as HTMLInputElement).name))]);
  for (const name of names) {
    if (!name || await page.locator(`input[type="radio"][name="${name}"]:checked`).count()) continue;
    await page.locator(`input[type="radio"][name="${name}"]`).first().check().catch(() => {});
  }
  const fields = page.locator('input:visible, textarea:visible, select:visible');
  const n = await fields.count();
  for (let k = 0; k < n; k++) {
    const f = fields.nth(k);
    if (await f.isDisabled().catch(() => true)) continue;
    const tag = await f.evaluate((e) => e.tagName.toLowerCase()).catch(() => '');
    const type = ((await f.getAttribute('type')) ?? 'text').toLowerCase();
    if (tag === 'select') {
      const val = await f.inputValue().catch(() => '');
      if (!val) await f.selectOption({ index: 1 }).catch(() => {});
      continue;
    }
    if (type === 'checkbox') { if (await f.getAttribute('required') !== null || await f.getAttribute('aria-required') === 'true') await f.check().catch(() => {}); continue; }
    if (['radio', 'file', 'hidden', 'submit', 'button', 'search', 'password', 'range', 'color'].includes(type)) continue;
    if ((await f.inputValue().catch(() => 'x')) !== '') continue;
    const hint = `${await f.getAttribute('name') ?? ''} ${await f.getAttribute('autocomplete') ?? ''} ${await f.getAttribute('aria-label') ?? ''} ${await f.getAttribute('placeholder') ?? ''}`.toLowerCase();
    let value = 'Journey test';
    if (type === 'email' || /mail/.test(hint)) value = `journey-${stamp}@journeys.test`;
    else if (type === 'tel' || /phone|tel|טלפון/.test(hint)) value = '0500000000';
    else if (type === 'date' || /birth|dob|לידה/.test(hint)) value = '2015-01-01';
    else if (type === 'number') value = '1';
    else if (tag === 'textarea') value = 'Journey walk test, please ignore.';
    await f.fill(value).catch(() => {});
  }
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
