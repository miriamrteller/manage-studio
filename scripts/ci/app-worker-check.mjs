#!/usr/bin/env node
/**
 * Runs the built app behind the real Worker config (wrangler dev, nothing is deployed) and checks
 * what a visitor's browser is told. Needs apps/web/dist, so it runs after the build in ci.yml.
 *
 * Why (29 Dec 2026, slow opening): nothing checked how long browsers may keep the app's files, how
 * much a first visit downloads, or whether the page waits for something. Unit tests can't see the
 * first (it is Cloudflare's own rules), so this asks the running Worker.
 *
 *   - a built file may be kept for a year; the page is checked every time
 *   - a built file that is gone gets a plain "not found" that nobody keeps, never the app's page
 *   - pages keep their framing rules
 *   - a studio's page asks for the studio itself, and goes out whole without waiting for any lookup
 *     (only the very first visit, with no icon remembered yet, may wait with the end of the page)
 *   - what every first visit downloads stays within a budget
 */
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync, rmSync } from 'node:fs';
import http from 'node:http';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const web = join(dirname(fileURLToPath(import.meta.url)), '../../apps/web');
const PORT = 8799;
const LOOKUP_PORT = 8798;
const LOOKUP_MS = 1000;
const ROOT = 'studios.test';
/** The language file is counted once: a visit needs one. Raise it only for something every page needs. */
export const START_BUDGET_KB = 600;

const problems = [];
const check = (ok, text) => {
  console.log(`${ok ? '✓' : '✗'} ${text}`);
  if (!ok) problems.push(text);
};

/** The addresses in the page that the browser downloads before the app can draw anything. */
export function startFiles(html) {
  const tags = html.match(/<(?:script|link)\b[^>]*>/g) ?? [];
  const files = tags
    .filter((t) => /^<script/.test(t) || /rel="(?:modulepreload|stylesheet)"/.test(t))
    .map((t) => /(?:src|href)="(\/assets\/[^"]+)"/.exec(t)?.[1])
    .filter(Boolean);
  return [...new Set(files)];
}

/** Like fetch, but with the studio's host name and the time each part arrived. */
function get(path, host, accept = 'text/html') {
  return new Promise((resolve, reject) => {
    const began = Date.now();
    const req = http.get({ host: '127.0.0.1', port: PORT, path, headers: { host, accept } }, (res) => {
      const parts = [];
      res.on('data', (d) => parts.push({ at: Date.now() - began, text: d.toString('utf8') }));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, parts, text: parts.map((p) => p.text).join('') }));
    });
    req.on('error', reject);
  });
}

async function main() {
  const row = { id: 'a-studio', name: 'A Studio', tenant_subdomain: 'one', language_default: 'he', logo_url: null };
  const lookups = http
    .createServer((req, res) => {
      setTimeout(() => {
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify([row]));
      }, LOOKUP_MS);
    })
    .listen(LOOKUP_PORT);

  // The live config without its routes, so the host name stays the one we ask for.
  const live = readFileSync(join(web, 'wrangler.jsonc'), 'utf8');
  const assets = /"assets":\s*(\{[\s\S]*?\n {2}\})/.exec(live)?.[1];
  const compat = /"compatibility_date":\s*"([^"]+)"/.exec(live)?.[1];
  const config = join(web, 'wrangler.check.generated.jsonc');
  writeFileSync(config, `{ "name": "app-worker-check", "compatibility_date": "${compat}", "main": "worker/index.ts", "assets": ${assets} }`);
  const wrangler = spawn(
    'pnpm',
    ['exec', 'wrangler', 'dev', '--config', config, '--port', String(PORT), '--ip', '127.0.0.1',
      '--var', `SUPABASE_URL:http://127.0.0.1:${LOOKUP_PORT}`, '--var', 'SUPABASE_PUBLISHABLE_KEY:check', '--var', `APP_ROOT_DOMAIN:${ROOT}`],
    { cwd: web, env: { ...process.env, WRANGLER_SEND_METRICS: 'false' }, stdio: ['ignore', 'pipe', 'pipe'], detached: true },
  );
  let log = '';
  wrangler.stdout.on('data', (d) => { log += d; });
  wrangler.stderr.on('data', (d) => { log += d; });

  try {
    let up = false;
    for (let i = 0; i < 60 && !up; i++) {
      up = await get('/', `app.${ROOT}`).then((r) => r.status === 200, () => false);
      if (!up) await new Promise((r) => setTimeout(r, 1000));
    }
    if (!up) throw new Error(`wrangler dev did not start:\n${log}`);

    const app = await get('/login', `app.${ROOT}`);
    const files = startFiles(app.text);
    check(app.status === 200 && files.length > 1, `a page answers with the app (${files.length} files to start)`);
    check(/must-revalidate|no-cache/.test(app.headers['cache-control'] ?? ''), `the page is checked every time (${app.headers['cache-control']})`);
    check(app.headers['x-frame-options'] === 'DENY', 'the page may not be framed');
    check(!app.text.includes('window.__studio=s'), "OpalSwift's own page asks for no studio");

    const file = await get(files[0], `one.${ROOT}`, '*/*');
    check(file.status === 200 && /max-age=31536000, immutable/.test(file.headers['cache-control'] ?? ''), `a built file may be kept for a year (${file.headers['cache-control']})`);
    for (const accept of ['*/*', 'text/html']) {
      const gone = await get('/assets/index-gone.js', `one.${ROOT}`, accept);
      check(gone.status === 404 && gone.headers['cache-control'] === 'no-store' && !gone.text.includes('<html'),
        `a built file that is gone: ${gone.status}, ${gone.headers['cache-control']}`);
    }

    const embed = await get('/embed/inquire', `one.${ROOT}`);
    check(embed.status === 200 && !embed.headers['x-frame-options'] && /frame-ancestors/.test(embed.headers['content-security-policy'] ?? ''), 'the enquiry form may be framed');

    const started = await get('/admin', `one.${ROOT}`);
    const first = started.parts[0];
    check(first.at < LOOKUP_MS - 200 && files.every((f) => first.text.includes(f)), `a studio's very first page starts at ${first.at} ms, before the lookup answers (${LOOKUP_MS} ms)`);
    const studio = await get('/admin', `one.${ROOT}`);
    const whole = studio.parts.at(-1);
    check(whole.at < LOOKUP_MS / 2 && studio.text.includes('id="root"'), `after that a studio's page is whole at ${whole.at} ms, with no lookup in its way`);
    const asks = studio.text.indexOf('window.__studio=s');
    check(asks > 0 && asks < studio.text.indexOf('/assets/') && studio.text.includes('p_subdomain=one&apikey='), 'the page asks for its studio before anything else');
    check(/no-cache/.test(studio.headers['cache-control'] ?? ''), `a studio's page is never reused (${studio.headers['cache-control']})`);

    const wording = /"he":"(\/assets\/[^"]+)"/.exec(app.text)?.[1];
    check(Boolean(wording), 'the page knows the wording files');
    const sizes = [...files, wording].filter(Boolean).map((f) => [f, gzipSync(readFileSync(join(web, 'dist', f))).length / 1024]);
    const total = Math.round(sizes.reduce((sum, [, kb]) => sum + kb, 0));
    for (const [f, kb] of sizes.sort((a, b) => b[1] - a[1])) console.log(`    ${kb.toFixed(0).padStart(4)} KB  ${f}`);
    check(total <= START_BUDGET_KB, `a first visit downloads ${total} KB before it draws (budget ${START_BUDGET_KB} KB)`);
  } finally {
    try { process.kill(-wrangler.pid, 'SIGTERM'); } catch { /* already gone */ }
    lookups.close();
    rmSync(config, { force: true });
  }
  if (problems.length) {
    console.log(`::error::App Worker check: ${problems.join('; ')}`);
    console.log(log.slice(-3000));
    process.exit(1);
  }
  process.exit(0);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await main();
