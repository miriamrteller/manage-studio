#!/usr/bin/env node
/**
 * How long the app takes to open, on a phone and on a computer, for a first visit and a
 * repeat visit. Opens public pages only: it signs in nowhere and saves nothing.
 *
 *   node scripts/ci/speed-check.mjs https://app.opalswift.com/ https://creativeballet.opalswift.com/login
 *
 * Phone: a slower processor (4x) on a 4G-like line (10 Mbps, 50 ms extra each way there and back).
 * Computer: no slowing down. Each visit is timed RUNS times and the middle one is reported.
 *
 *   html    the page's address answered (first byte)
 *   paint   the first thing drawn
 *   ready   the page's own content is on screen (a heading or a sign-in box, not "Loading")
 *   files   built files asked for over the network, and how many of those were only "still the same?"
 *   KB      downloaded
 *   lookup  when the browser asked the database which studio this is, and how long that took
 *
 * Playwright comes from apps/web, so run it after `pnpm install`.
 * Used by .github/workflows/speed-check.yml.
 */
import { appendFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const RUNS = Number(process.env.SPEED_RUNS || 3);
const READY = 'main h1, main h2, main input[type="email"], #root form input';
const PROFILES = [
  { name: 'phone', viewport: { width: 390, height: 844 }, isMobile: true, cpu: 4, net: { latency: 50, downloadThroughput: 1.25e6, uploadThroughput: 5e5 } },
  { name: 'computer', viewport: { width: 1366, height: 768 }, isMobile: false, cpu: 1, net: null },
];

export const median = (values) => {
  const list = values.filter((v) => typeof v === 'number' && Number.isFinite(v)).sort((a, b) => a - b);
  return list.length ? Math.round(list[Math.floor((list.length - 1) / 2)]) : null;
};

async function visit(context, profile, url) {
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send('Network.enable');
  if (profile.net) await cdp.send('Network.emulateNetworkConditions', { offline: false, ...profile.net });
  if (profile.cpu > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: profile.cpu });
  let bytes = 0;
  let files = 0;
  let unchanged = 0;
  const requests = new Map();
  cdp.on('Network.requestWillBeSent', (e) => requests.set(e.requestId, { url: e.request.url }));
  cdp.on('Network.responseReceivedExtraInfo', (e) => {
    const r = requests.get(e.requestId);
    if (!r?.url.includes('/assets/')) return;
    files += 1;
    if (e.statusCode === 304) unchanged += 1;
  });
  cdp.on('Network.loadingFinished', (e) => { bytes += e.encodedDataLength; });
  await page.addInitScript((selector) => {
    const look = () => {
      const shown = [...document.querySelectorAll(selector)].some((el) => el.getClientRects().length);
      if (shown) window.__ready = performance.now();
      else setTimeout(look, 16);
    };
    look();
  }, READY);
  await page.goto(url, { waitUntil: 'load', timeout: 60_000 });
  await page.waitForFunction(() => window.__ready, undefined, { timeout: 15_000 }).catch(async () => {
    const seen = await page.locator('body').innerText().catch(() => '');
    console.log(`No content on ${url} (${profile.name}) after 15 seconds. It showed: ${seen.slice(0, 300).replace(/\s+/g, ' ')}`);
  });
  await page.waitForLoadState('networkidle', { timeout: 3_000 }).catch(() => {});
  const timing = await page.evaluate(() => {
    const nav = performance.getEntriesByType('navigation')[0];
    const paint = performance.getEntriesByName('first-contentful-paint')[0];
    const lookup = performance.getEntriesByType('resource').find((r) => r.name.includes('/rpc/get_tenant_config'));
    return {
      html: nav.responseStart,
      paint: paint?.startTime,
      ready: window.__ready,
      lookupAt: lookup?.startTime,
      lookupTook: lookup?.duration,
    };
  });
  await page.close();
  return { ...timing, kb: bytes / 1024, files, unchanged };
}

async function main() {
  const urls = process.argv.slice(2);
  if (!urls.length) throw new Error('Give at least one address');
  const here = dirname(fileURLToPath(import.meta.url));
  const { chromium } = createRequire(join(here, '../../apps/web/package.json'))('@playwright/test');
  const browser = await chromium.launch();
  const rows = [];
  for (const url of urls) {
    for (const profile of PROFILES) {
      const all = { first: [], repeat: [] };
      for (let i = 0; i < RUNS; i++) {
        const context = await browser.newContext({ viewport: profile.viewport, isMobile: profile.isMobile });
        all.first.push(await visit(context, profile, url));
        all.repeat.push(await visit(context, profile, url));
        console.log(`${url} ${profile.name} #${i + 1}: first ${JSON.stringify(all.first[i])} repeat ${JSON.stringify(all.repeat[i])}`);
        await context.close();
      }
      for (const kind of ['first', 'repeat']) {
        const m = (key) => median(all[kind].map((v) => v[key]));
        rows.push([url, profile.name, kind, m('html'), m('paint'), m('ready'), m('files'), m('unchanged'), m('kb'), m('lookupAt'), m('lookupTook')]);
      }
    }
  }
  await browser.close();
  const head = ['page', 'on', 'visit', 'html ms', 'paint ms', 'ready ms', 'files', 'of those unchanged', 'KB', 'lookup at ms', 'lookup took ms'];
  const line = (cells) => `| ${cells.map((c) => c ?? '-').join(' | ')} |`;
  const table = [line(head), line(head.map(() => '---')), ...rows.map(line)].join('\n');
  console.log(table);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### Opening times (middle of ${RUNS})\n\n${table}\n`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await main();
