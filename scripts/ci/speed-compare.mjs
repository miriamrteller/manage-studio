#!/usr/bin/env node
/**
 * Times two (or more) builds of the app against each other, on one machine, taking turns, so chance
 * and the time of day can't explain a difference. Also times what a signed-in studio waits for.
 *
 *   node scripts/ci/speed-compare.mjs old=/tmp/old/apps/web new=apps/web
 *
 * Each folder is a built apps/web (dist and worker). Everything runs here: each build behind its own
 * Worker (wrangler dev), a throwaway Supabase with the demo studios, and a small proxy in front of
 * both that adds the distances real visitors have:
 *   - the browser is on a phone's or a computer's line (LINES), and 100 ms from the database
 *   - for the Worker the database is 300 ms away (live on 29 Dec 2026 its lookup took 460 ms, a
 *     browser's 190 ms)
 * The first build in the list is the one the others are compared with.
 *
 * Used by .github/workflows/speed-compare.yml.
 */
import { execFileSync, spawn } from 'node:child_process';
import { createHash, createPublicKey } from 'node:crypto';
import { appendFileSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import http2 from 'node:http2';
import { createRequire } from 'node:module';
import net from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const RUNS = Number(process.env.SPEED_RUNS || 5);
const DB = process.env.SPEED_DB_URL || 'http://127.0.0.1:54321';
/** What the builds were given as VITE_SUPABASE_URL. */
export const DB_PROXY_PORT = 54399;
const DB_MS = 100;
const WORKER_DB_MS = 300;
const STUDIO = 'creativeballet';
const OWNER = { email: 'admin@opalswift.com', password: process.env.E2E_ADMIN_PASSWORD ?? 'devPassword123' };
const PROFILES = {
  phone: { viewport: { width: 390, height: 844 }, isMobile: true, cpu: 4, line: 0 },
  computer: { viewport: { width: 1366, height: 768 }, isMobile: false, cpu: 1, line: 1 },
};

/**
 * How far away and how fast a visitor's line is: ms one way, bytes a ms down and up. The line itself
 * is slow (slowLine), not Chrome's own "slow network": with that one on, Chrome now and then lost a
 * page's files although every one of them had been sent, and the page stayed blank. That happened to
 * the old and the new build alike, and never with it off.
 */
const LINES = [
  { away: 40, down: 1250, up: 500 },
  { away: 20, down: 6250, up: 1250 },
];

export const median = (values) => {
  const list = values.filter((v) => typeof v === 'number' && Number.isFinite(v)).sort((a, b) => a - b);
  return list.length ? Math.round(list[Math.floor((list.length - 1) / 2)]) : null;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Passes requests on to the database after a wait; the Worker (not a browser) waits longer. */
function slowDatabase() {
  const target = new URL(DB);
  return http
    .createServer((req, res) => {
      setTimeout(() => {
        // The live gateway takes the public key from the address too; the local one only as a header.
        const key = new URL(req.url, DB).searchParams.get('apikey');
        const headers = { ...req.headers, host: target.host, ...(key && !req.headers.apikey ? { apikey: key } : {}) };
        const up = http.request(
          { host: target.hostname, port: target.port, path: req.url, method: req.method, headers, agent: false },
          (r) => { res.writeHead(r.statusCode, r.headers); r.pipe(res); },
        );
        up.on('error', (err) => { console.log(`database: ${err.message} ${req.url}`); res.writeHead(502); res.end(); });
        req.pipe(up);
      }, (req.headers['user-agent'] ?? '').includes('Mozilla') ? DB_MS : WORKER_DB_MS);
    })
    .listen(DB_PROXY_PORT, '127.0.0.1');
}

/** Lets a connection through as over a distance and at a speed: everything arrives, whole and in order, only later. */
export function slowLine(to, { away, down, up }) {
  const pass = (from, on, speed) => {
    const queue = [];
    let waiting = 0;
    let free = 0;
    let busy = false;
    let ended = false;
    const next = () => {
      if (busy) return;
      if (!queue.length) { if (ended) on.end(); return; }
      busy = true;
      setTimeout(() => {
        const { part } = queue.shift();
        waiting -= part.length;
        busy = false;
        if (!on.destroyed) on.write(part);
        if (waiting < 131_072) from.resume();
        next();
      }, Math.max(0, queue[0].due - Date.now()));
    };
    from.on('data', (data) => {
      for (let i = 0; i < data.length; i += 16_384) {
        const part = data.subarray(i, i + 16_384);
        free = Math.max(free, Date.now()) + part.length / speed;
        queue.push({ part, due: free + away });
        waiting += part.length;
      }
      if (waiting > 262_144) from.pause();
      next();
    });
    from.on('end', () => { ended = true; next(); });
    from.on('error', () => on.destroy());
    from.on('close', () => { if (!ended) on.destroy(); });
  };
  return net.createServer({ allowHalfOpen: true, noDelay: true }, (visitor) => {
    const site = net.connect({ host: '127.0.0.1', port: to, allowHalfOpen: true, noDelay: true });
    pass(visitor, site, up);
    pass(site, visitor, down);
  });
}

/** One build behind its Worker, and in front of it the HTTP/2 a visitor's browser gets from Cloudflare. */
async function serve(name, folder, index, tls) {
  const web = resolve(folder);
  const port = 8810 + index * 10;
  const live = readFileSync(join(web, 'wrangler.jsonc'), 'utf8');
  const assets = /"assets":\s*(\{[\s\S]*?\n {2}\})/.exec(live)?.[1];
  const compat = /"compatibility_date":\s*"([^"]+)"/.exec(live)?.[1];
  const config = join(web, 'wrangler.compare.generated.jsonc');
  writeFileSync(config, `{ "name": "speed-${index}", "compatibility_date": "${compat}", "main": "worker/index.ts", "assets": ${assets} }`);
  const child = spawn(
    'pnpm',
    ['exec', 'wrangler', 'dev', '--config', config, '--port', String(port), '--inspector-port', String(port + 1), '--ip', '127.0.0.1',
      '--var', `SUPABASE_URL:http://127.0.0.1:${DB_PROXY_PORT}`, '--var', `SUPABASE_PUBLISHABLE_KEY:${process.env.VITE_SUPABASE_PUBLISHABLE_KEY}`,
      '--var', 'APP_ROOT_DOMAIN:localhost'],
    { cwd: web, env: { ...process.env, WRANGLER_SEND_METRICS: 'false' }, stdio: ['ignore', 'pipe', 'pipe'], detached: true },
  );
  let log = '';
  child.stdout.on('data', (d) => { log += d; });
  child.stderr.on('data', (d) => { log += d; });

  const front = http2.createSecureServer({ ...tls, allowHTTP1: true }, (req, res) => {
    const headers = Object.fromEntries(Object.entries(req.headers).filter(([k]) => !k.startsWith(':')));
    headers.host = (req.headers[':authority'] ?? req.headers.host).replace(/:\d+$/, '');
    const up = http.request({ host: '127.0.0.1', port, path: req.url, method: req.method, headers, agent: false }, (r) => {
      const out = Object.fromEntries(Object.entries(r.headers).filter(([k]) => !['connection', 'transfer-encoding', 'keep-alive'].includes(k)));
      res.writeHead(r.statusCode, out);
      r.pipe(res);
    });
    up.on('error', (err) => { console.log(`${name}: ${err.message} ${req.url}`); res.writeHead(502); res.end(); });
    req.pipe(up);
  });
  front.listen(port + 2, '127.0.0.1');
  const lines = LINES.map((line, i) => slowLine(port + 2, line).listen(port + 3 + i, '127.0.0.1'));
  for (let i = 0; ; i++) {
    const ok = await new Promise((done) => http.get({ host: '127.0.0.1', port, path: '/', headers: { host: 'app.localhost', accept: 'text/html' } }, (r) => { r.resume(); done(r.statusCode === 200); }).on('error', () => done(false)));
    if (ok) break;
    if (i > 60) throw new Error(`${name}: wrangler dev did not start\n${log}`);
    await sleep(1000);
  }
  return { name, address: (host, { line }) => `https://${host}.localhost:${port + 3 + line}`, stop: () => { for (const s of [front, ...lines]) s.close(); try { process.kill(-child.pid, 'SIGTERM'); } catch { /* gone */ } } };
}

/** What a page shows while something in it is still loading. */
const LOADING = '[aria-busy="true"], [role="status"] .animate-spin, main .animate-spin, main .animate-pulse, main [class*="skeleton" i]';

/**
 * Runs in the page. Notes when the page's own heading is on screen (a different one, after a move
 * inside the app), and when the page last changed: with no database call under way and nothing
 * changing for a while, everything on it is in.
 */
function watchForContent(loading) {
  performance.setResourceTimingBufferSize(5000);
  const seen = (el) => el.getClientRects().length > 0;
  const headings = () => [...document.querySelectorAll('main h1, main h2, main input[type="email"]')].filter(seen).map((h) => h.textContent + h.tagName).join('|');
  const w = (window.__watch = { from: 0, left: '', heading: undefined, changed: 0, calls: 0 });
  window.__leave = () => Object.assign(w, { from: performance.now(), left: headings(), heading: undefined, changed: 0 });
  const realFetch = window.fetch;
  window.fetch = (...args) => {
    const counts = /\/(rest|functions)\/v1\//.test(String(args[0]?.url ?? args[0]));
    if (counts) w.calls += 1;
    return realFetch(...args).finally(() => { if (counts) w.calls -= 1; });
  };
  new MutationObserver((list) => {
    if (list.some((m) => (m.target.nodeType === 1 ? m.target : m.target.parentElement)?.closest?.('main'))) w.changed = performance.now();
  }).observe(document, { subtree: true, childList: true, characterData: true });
  const look = () => {
    const now = headings();
    if (now && now !== w.left) w.heading ??= performance.now();
    if (w.calls || [...document.querySelectorAll(loading)].some(seen)) w.busy = performance.now();
    setTimeout(look, 16);
  };
  look();
}

async function open(context, profile) {
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  if (profile.cpu > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: profile.cpu });
  await page.addInitScript(watchForContent, LOADING);
  return page;
}

/** Waits until everything on the page is in; gives when its heading came, and when the last of it did. */
async function whenReady(page) {
  await page.waitForFunction(
    () => {
      const w = window.__watch;
      return w.heading !== undefined && performance.now() - Math.max(w.heading, w.changed, w.busy ?? 0) > 700;
    },
    undefined, { timeout: 20_000, polling: 50 },
  ).catch(async (err) => {
    const seen = await page.evaluate((loading) => ({
      address: location.href,
      started: window.__appStarted ?? false,
      page: document.documentElement.outerHTML.length,
      studio: window.__studio?.rows === undefined ? 'no answer yet' : 'answered',
      watch: window.__watch,
      now: performance.now(),
      loading: [...document.querySelectorAll(loading)].filter((el) => el.getClientRects().length).map((el) => el.outerHTML.slice(0, 160)).slice(0, 5),
      text: document.body.innerText.slice(0, 300).replace(/\s+/g, ' '),
    }), LOADING);
    console.log(`Never ready: ${JSON.stringify(seen, null, 1)}`);
    throw err;
  });
  return page.evaluate(() => {
    const w = window.__watch;
    return { heading: w.heading - w.from, all: Math.max(w.heading, w.changed) - w.from };
  });
}

/** The database calls of a page: how many, and how many had to wait for one another (steps). */
async function calls(page, since = 0) {
  return page.evaluate((from) => {
    const list = performance.getEntriesByType('resource')
      .filter((r) => r.startTime >= from && /\/(rest|auth|functions)\/v1\//.test(r.name))
      .sort((a, b) => a.startTime - b.startTime)
      .map((r) => ({ at: Math.round(r.startTime - from), end: Math.round(r.responseEnd - from), name: `${r.name.replace(/^.*\/v1\//, '').replace(/\?.*$/, '')}${r.responseStatus >= 400 ? ` (${r.responseStatus})` : ''}` }));
    let steps = 0;
    let until = -1;
    for (const c of list) if (c.at >= until) { steps += 1; until = c.end; } else until = Math.min(until, c.end);
    return { list, steps };
  }, since);
}

async function publicPages(browser, builds, results, note) {
  const pages = [['studio home', STUDIO, '/'], ['studio login', STUDIO, '/login'], ['OpalSwift login', 'app', '/login']];
  for (const [device, profile] of Object.entries(PROFILES)) {
    for (const [label, host, path] of pages) {
      for (let run = 0; run < RUNS; run++) {
        // Taking turns, and not always in the same order.
        const turn = run % 2 ? [...builds].reverse() : builds;
        for (const build of turn) {
          const context = await browser.newContext({ viewport: profile.viewport, isMobile: profile.isMobile });
          for (const visit of ['first', 'repeat']) {
            const page = await open(context, profile);
            await page.goto(build.address(host, profile) + path, { waitUntil: 'commit' });
            const { heading } = await whenReady(page);
            note(results, `${label}, ${device}, ${visit} visit`, build.name, heading);
            await page.close();
          }
          await context.close();
        }
      }
    }
  }
}

async function signIn(browser, build) {
  const context = await browser.newContext({ viewport: PROFILES.computer.viewport });
  const page = await context.newPage();
  const at = build.address(STUDIO, PROFILES.computer);
  await page.goto(`${at}/login`);
  await page.locator('input[type="email"]').first().fill(OWNER.email);
  await page.locator('input[type="password"]').first().fill(OWNER.password);
  await page.locator('form').getByRole('button', { name: /sign in|login|התחבר/i }).first().click();
  await page.waitForURL((url) => !url.pathname.startsWith('/login'), { timeout: 30_000 });
  for (let i = 0; i < 2; i++) {
    await page.goto(`${at}/admin`);
    await page.waitForLoadState('networkidle', { timeout: 10_000 }).catch(() => {});
    for (let k = 0; k < 3; k++) {
      const dialog = page.getByRole('dialog').first();
      if (!(await dialog.isVisible().catch(() => false))) break;
      await page.keyboard.press('Escape');
      await sleep(500);
    }
    const terms = page.locator('section[aria-labelledby="platform-terms-title"]');
    if (await terms.isVisible().catch(() => false)) {
      await terms.getByRole('checkbox').check();
      await terms.getByRole('button').last().click();
      await terms.waitFor({ state: 'hidden', timeout: 15_000 });
    }
  }
  const state = await context.storageState();
  await context.close();
  return state;
}

/** What a studio's owner does all day: opens the app, then goes from page to page inside it. */
async function signedIn(browser, builds, results, note, person, traces) {
  const profile = PROFILES.computer;
  const stops = [['dashboard', '/admin'], ["a client's page", `/admin/people/${person}`], ['Finance', '/admin/finance']];
  const sessions = new Map();
  for (const build of builds) sessions.set(build, await signIn(browser, build));
  const contexts = new Map();
  for (const build of builds) contexts.set(build, await browser.newContext({ viewport: profile.viewport, storageState: sessions.get(build) }));
  for (let run = -1; run < RUNS; run++) {
    for (const build of run % 2 ? [...builds].reverse() : builds) {
      const context = contexts.get(build);
      const at = build.address(STUDIO, profile);
      for (const [label, path] of stops) {
        const page = await open(context, profile);
        await page.goto(at + path, { waitUntil: 'commit' });
        const { heading, all } = await whenReady(page);
        if (run >= 0) {
          note(results, `${label}, opened from a link or a refresh: heading`, build.name, heading);
          note(results, `${label}, opened from a link or a refresh: everything on it`, build.name, all);
          if (run === 0) traces.push([`${build.name}: ${label}, opened`, all, await calls(page)]);
        }
        await page.close();
      }
      // The same pages, moving inside the app, twice: the second time their code is already here.
      const page = await open(context, profile);
      await page.goto(`${at}/admin`, { waitUntil: 'commit' });
      await whenReady(page);
      for (const round of ['first time', 'again']) {
        for (const [label, path] of [stops[1], stops[2], stops[0]]) {
          const from = await page.evaluate((to) => {
            window.__leave();
            history.pushState({}, '', to);
            dispatchEvent(new PopStateEvent('popstate', { state: {} }));
            return window.__watch.from;
          }, path);
          const { heading, all } = await whenReady(page);
          if (run >= 0) {
            note(results, `${label}, moving inside the app, ${round}: heading`, build.name, heading);
            note(results, `${label}, moving inside the app, ${round}: everything on it`, build.name, all);
            if (run === 0) traces.push([`${build.name}: ${label}, inside the app, ${round}`, all, await calls(page, from)]);
          }
        }
      }
      await page.close();
    }
  }
}

async function main() {
  const given = process.argv.slice(2).map((a) => a.split('='));
  if (given.length < 2) throw new Error('Give at least two builds: old=/folder new=/folder');
  const here = dirname(fileURLToPath(import.meta.url));
  const { chromium } = createRequire(join(here, '../../apps/web/package.json'))('@playwright/test');

  const dir = mkdtempSync(join(tmpdir(), 'speed-'));
  execFileSync('openssl', ['req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes', '-days', '2', '-subj', '/CN=localhost',
    '-addext', 'subjectAltName=DNS:localhost,DNS:*.localhost', '-keyout', join(dir, 'key.pem'), '-out', join(dir, 'cert.pem')], { stdio: 'ignore' });
  const tls = { key: readFileSync(join(dir, 'key.pem')), cert: readFileSync(join(dir, 'cert.pem')) };
  // This one certificate counts as a real one, so the browser keeps files as it does for a real site.
  const pin = createHash('sha256').update(createPublicKey(tls.cert).export({ type: 'spki', format: 'der' })).digest('base64');

  const database = slowDatabase();
  const builds = [];
  const results = new Map();
  const traces = [];
  const note = (map, what, build, ms) => {
    if (!map.has(what)) map.set(what, {});
    (map.get(what)[build] ??= []).push(ms);
  };
  let browser;
  try {
    for (const [i, [name, folder]] of given.entries()) builds.push(await serve(name, folder, i, tls));
    browser = await chromium.launch({ args: [`--ignore-certificate-errors-spki-list=${pin}`] });
    const parts = (process.env.SPEED_PARTS || 'public,signed-in').split(',');
    if (parts.includes('signed-in')) await signedIn(browser, builds, results, note, process.env.SPEED_PERSON, traces);
    if (parts.includes('public')) await publicPages(browser, builds, results, note);
  } finally {
    await browser?.close();
    for (const b of builds) b.stop();
    database.close();
  }

  const names = builds.map((b) => b.name);
  const line = (cells) => `| ${cells.join(' | ')} |`;
  const rows = [...results].map(([what, by]) => {
    const mid = names.map((n) => median(by[n] ?? []));
    const cells = names.map((n, i) => {
      const v = (by[n] ?? []).slice().sort((a, b) => a - b);
      return `${mid[i]} (${Math.round(v[0])} to ${Math.round(v.at(-1))})`;
    });
    return line([what, ...cells, ...mid.slice(1).map((m) => `${m - mid[0] > 0 ? '+' : ''}${m - mid[0]}`)]);
  });
  const table = [
    line(['ms until it is on screen, middle (fastest to slowest)', ...names, ...names.slice(1).map((n) => `${n} against ${names[0]}`)]),
    line(['---', ...names.map(() => '---'), ...names.slice(1).map(() => '---')]),
    ...rows,
  ].join('\n');
  console.log(`TABLE\n${table}\nEND TABLE`);
  for (const [what, all, { list, steps }] of traces) {
    console.log(`TRACE ${what}: all in at ${Math.round(all)} ms, ${list.length} database calls in ${steps} steps`);
    for (const c of list) console.log(`   ${String(c.at).padStart(5)} to ${String(c.end).padStart(5)}  ${c.name}`);
  }
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### Old and new in turn, ${RUNS} times each\n\n${table}\n`);
  process.exit(0);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await main();
