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
 *   - the browser is 40 ms from the app and the database gateway, the database 60 ms further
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
import net from 'node:net';
import https from 'node:https';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const RUNS = Number(process.env.SPEED_RUNS || 9);
const DB = process.env.SPEED_DB_URL || 'http://127.0.0.1:54321';
/** What the builds were given as VITE_SUPABASE_URL. */
export const DB_PROXY_PORT = 54399;
const DB_MS = 60;
const WORKER_DB_MS = 300;
const STUDIO = 'creativeballet';
const OWNER = { email: 'admin@opalswift.com', password: process.env.E2E_ADMIN_PASSWORD ?? 'devPassword123' };
const PROFILES = {
  phone: { viewport: { width: 390, height: 844 }, isMobile: true, cpu: 4, net: { latency: 80, downloadThroughput: 1.25e6, uploadThroughput: 5e5 } },
  computer: { viewport: { width: 1366, height: 768 }, isMobile: false, cpu: 1, net: { latency: 40, downloadThroughput: 6.25e6, uploadThroughput: 1.25e6 } },
};

export const median = (values) => {
  const list = values.filter((v) => typeof v === 'number' && Number.isFinite(v)).sort((a, b) => a - b);
  return list.length ? Math.round(list[Math.floor((list.length - 1) / 2)]) : null;
};
/** Requests the front has passed on and not had a full answer to. */
const waiting = new Map();
const ARM = process.env.ARM || 'asis';
const connections = new Map();
function connectionOf(req) {
  const key = req.stream?.session ?? req.socket;
  if (!connections.has(key)) {
    const c = { no: connections.size + 1, lines: [], host: req.headers[':authority'] ?? req.headers.host, session: req.stream?.session ?? null, at: Date.now() };
    connections.set(key, c);
    (req.stream?.session ?? req.socket).on('close', () => { c.closedAt = Date.now(); });
  }
  return connections.get(key);
}
let asked = 0;
const tally = {};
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

  const onRequest = (req, res) => {
    const conn = connectionOf(req);
    const line = { url: req.url.replace(/^.*\//, ''), at: Date.now(), end: null, sent: 0 };
    conn.lines.push(line);
    res.on('finish', () => { line.end = 'finished'; });
    res.on('close', () => { line.end = `${line.end ?? 'not finished'} closed`; });

    const headers = Object.fromEntries(Object.entries(req.headers).filter(([k]) => !k.startsWith(':')));
    const id = ++asked;
    const w = { name, url: req.url, at: Date.now(), state: 'asked', sent: 0 };
    waiting.set(id, w);
    res.on('close', () => waiting.delete(id));
    headers.host = (req.headers[':authority'] ?? req.headers.host).replace(/:\d+$/, '');
    const up = http.request({ host: '127.0.0.1', port, path: req.url, method: req.method, headers, agent: false }, (r) => {
      const out = Object.fromEntries(Object.entries(r.headers).filter(([k]) => !['connection', 'transfer-encoding', 'keep-alive'].includes(k)));
      w.state = `answering ${r.statusCode} ${r.headers['content-length'] ?? 'chunked'}`;
      r.on('data', (d) => { w.sent += d.length; });
      r.on('end', () => { w.state += ' ended'; });
      r.on('aborted', () => { w.state += ' ABORTED'; });
      res.writeHead(r.statusCode, out);
      r.pipe(res);
    });
    up.on('error', (err) => { console.log(`${name}: ${err.message} ${req.url}`); res.writeHead(502); res.end(); });
    req.pipe(up);
  };
  const front = ARM === 'http1' ? https.createServer(tls, onRequest) : http2.createSecureServer({ ...tls, allowHTTP1: true }, onRequest);
  // realslow: the line itself is slow (50 ms and 10 Mbps each way, per connection), Chrome pretends nothing.
  if (ARM === 'realslow') {
    front.listen(port + 3, '127.0.0.1');
    const slow = (from, to, rate) => {
      const queue = []; let waiting = 0; let busy = false; let free = 0; let ended = false;
      const pump = () => {
        if (busy) return;
        const next = queue[0];
        if (!next) { if (ended) to.end(); return; }
        busy = true;
        setTimeout(() => {
          queue.shift(); waiting -= next.d.length; busy = false;
          if (!to.destroyed) to.write(next.d);
          if (waiting < 131072 && from.isPaused()) from.resume();
          pump();
        }, Math.max(0, next.due - Date.now()));
      };
      from.on('data', (d) => {
        for (let i = 0; i < d.length; i += 16384) {
          const part = d.subarray(i, i + 16384);
          free = Math.max(free, Date.now()) + part.length / rate;
          queue.push({ d: part, due: free + 50 }); waiting += part.length;
        }
        if (waiting >= 262144) from.pause();
        pump();
      });
      from.on('end', () => { ended = true; pump(); });
      from.on('error', () => to.destroy());
      from.on('close', () => { if (!ended) to.destroy(); });
    };
    net.createServer({ allowHalfOpen: true }, (a) => {
      const b = net.connect({ host: '127.0.0.1', port: port + 3, allowHalfOpen: true });
      a.setNoDelay(true); b.setNoDelay(true);
      slow(a, b, 500); slow(b, a, 1250);
    }).listen(port + 2, '127.0.0.1');
  } else front.listen(port + 2, '127.0.0.1');
  for (let i = 0; ; i++) {
    const ok = await new Promise((done) => http.get({ host: '127.0.0.1', port, path: '/', headers: { host: 'app.localhost', accept: 'text/html' } }, (r) => { r.resume(); done(r.statusCode === 200); }).on('error', () => done(false)));
    if (ok) break;
    if (i > 60) throw new Error(`${name}: wrangler dev did not start\n${log}`);
    await sleep(1000);
  }
  return { name, address: (host) => `https://${host}.localhost:${port + 2}`, stop: () => { front.close(); try { process.kill(-child.pid, 'SIGTERM'); } catch { /* gone */ } } };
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
  const open_ = new Map();
  page.stillOpen = open_;
  page.on('request', (q) => open_.set(q, Date.now()));
  page.on('requestfinished', (q) => open_.delete(q));
  page.on('requestfailed', (q) => { open_.delete(q); console.log(`failed: ${q.url()} ${q.failure()?.errorText}`); });
  page.on('pageerror', (e) => console.log(`page error: ${e.message}`));
  const cdp = await context.newCDPSession(page);
  await cdp.send('Network.enable');
  if (ARM !== 'noslow' && ARM !== 'realslow') await cdp.send('Network.emulateNetworkConditions', { offline: false, ...profile.net });
  if (profile.cpu > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: profile.cpu });
  await page.addInitScript(watchForContent, LOADING);
  return page;
}

async function whenReady(page) {
  const version = new URL(page.url()).port;
  const t = (tally[version] ??= { ok: 0, late: 0, never: 0 });
  const ready = (ms) => page.waitForFunction(() => {
    const w = window.__watch;
    return w.heading !== undefined && performance.now() - Math.max(w.heading, w.changed, w.busy ?? 0) > 700;
  }, undefined, { timeout: ms, polling: 50 }).then(() => true, () => false);
  if (await ready(12_000)) t.ok += 1;
  else {
    const seen = await page.evaluate(() => ({
      address: location.href, now: performance.now(), started: window.__appStarted ?? false, state: document.readyState,
      page: document.documentElement.outerHTML.length, tail: document.documentElement.outerHTML.slice(-160),
      loaded: performance.getEntriesByType('resource').map((r) => `${r.name.replace(/^.*\//, '').slice(0, 40)} ${Math.round(r.startTime)}-${Math.round(r.responseEnd)} ${r.responseStatus} ${r.transferSize}`),
      scripts: [...document.querySelectorAll('script[src],link[rel=modulepreload],link[rel=stylesheet]')].map((e) => (e.src || e.href).replace(/^.*\//, '')),
      watch: window.__watch,
    }));
    console.log(`NEVER ${JSON.stringify(seen)}`);
    console.log(`NEVER the browser still waits for ${JSON.stringify([...page.stillOpen].map(([q, at]) => `${q.url()} ${Date.now() - at}`))}`);
    console.log(`NEVER the front still holds ${JSON.stringify([...waiting.values()].map((w) => ({ ...w, ms: Date.now() - w.at })))}`);
    if (await ready(40_000)) { t.late += 1; console.log(`NEVER, but it came after ${Math.round(await page.evaluate(() => performance.now()))} ms`); }
    else { t.never += 1; console.log('NEVER, also not after 52 seconds'); return { heading: NaN, all: NaN }; }
  }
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

async function publicPages(browser, builds) {
  const until = Date.now() + 9 * 60_000;
  const hosts = [[STUDIO, '/'], [STUDIO, '/login'], ['app', '/login']];
  let turn = 0;
  const worker = async () => {
    while (Date.now() < until) {
      const n = turn++;
      const build = builds[n % builds.length];
      const [host, path] = hosts[Math.floor(n / 2) % 3];
      const profile = Math.floor(n / 6) % 2 ? PROFILES.computer : PROFILES.phone;
      const context = await browser.newContext({ viewport: profile.viewport, isMobile: profile.isMobile });
      for (const visit of ['first', 'repeat']) {
        const key = `${build.name} ${visit}`;
        const t = (tally[key] ??= { ok: 0, never: 0 });
        const page = await open(context, profile);
        const from = Date.now();
        await page.goto(build.address(host) + path, { waitUntil: 'commit' });
        const ok = await page.waitForFunction(() => window.__watch.heading !== undefined, undefined, { timeout: 25_000, polling: 100 }).then(() => true, () => false);
        if (ok) t.ok += 1;
        else {
          t.never += 1;
          const stuck = [...page.stillOpen.keys()].map((q) => q.url().replace(/^.*\//, ''));
          console.log(`NEVER ${key} ${host}${path} opened ${n}: started ${await page.evaluate(() => window.__appStarted ?? false)}, the browser waits for ${stuck.length} files: ${stuck.slice(0, 6).join(' ')}`);
          for (const c of connections.values()) {
            const lines = c.lines.filter((l) => l.at >= from - 50);
            if (!lines.length || !c.lines.some((l) => stuck.includes(l.url)) && !(c.host ?? '').startsWith(host)) continue;
            const got = lines.filter((l) => stuck.includes(l.url));
            console.log(`NEVER   connection ${c.no} to ${c.host}: ${lines.length} requests since, ${got.length} of the stuck ones; ends ${JSON.stringify(got.reduce((m, l) => { const k = `${l.end}`; m[k] = (m[k] ?? 0) + 1; return m; }, {}))}; closed ${c.closedAt ? c.closedAt - from : 'no'}; ${c.session && !c.session.destroyed ? JSON.stringify(c.session.state) : 'session gone'}`);
          }
        }
        await page.close();
      }
      await context.close();
      for (const [k, c] of connections) if (c.closedAt && Date.now() - c.closedAt > 60_000) connections.delete(k);
    }
  };
  await Promise.all([1, 2, 3, 4].map(worker));
}

async function signIn(browser, build) {
  const context = await browser.newContext({ viewport: PROFILES.computer.viewport });
  const page = await context.newPage();
  const at = build.address(STUDIO);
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
      const at = build.address(STUDIO);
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
    // How long the page is before its script has run: whole, against what the blank one held (8677).
    for (const build of builds) {
      const context = await browser.newContext();
      await context.route(/\/assets\//, (route) => route.abort());
      for (const host of ['app', STUDIO]) {
        const page = await context.newPage();
        await page.goto(build.address(host) + '/login', { waitUntil: 'commit' });
        await sleep(900);
        console.log(`WHOLE ${build.name} ${host} ${await page.evaluate(() => `${document.readyState} ${document.documentElement.outerHTML.length} body ${document.body?.innerHTML.length} links ${document.querySelectorAll('link').length} scripts ${document.scripts.length}`)}`);
        await page.close();
      }
      await context.close();
    }
    const parts = (process.env.SPEED_PARTS || 'public,signed-in').split(',');
    if (parts.includes('signed-in')) await signedIn(browser, builds, results, note, process.env.SPEED_PERSON, traces);
    if (parts.includes('public')) await publicPages(browser, builds, results, note);
  } finally {
    console.log(`TALLY ${JSON.stringify(tally)}`);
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
