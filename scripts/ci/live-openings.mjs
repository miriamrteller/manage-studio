// Diagnosis only: opens the live sign-in page again and again, gently, with nothing in between,
// and says when a page stays blank. Signs in nowhere, saves nothing.
import { createRequire } from 'node:module';
import { join } from 'node:path';
const { chromium } = createRequire(join(process.cwd(), 'apps/web/package.json'))('@playwright/test');
const url = process.argv[2];
const runs = Number(process.env.RUNS || 70);
const READY = 'main h1, main h2, main input[type="email"], #root form input';
const PROFILES = [
  { name: 'phone', viewport: { width: 390, height: 844 }, isMobile: true, cpu: 4, net: { latency: 50, downloadThroughput: 1.25e6, uploadThroughput: 5e5 } },
  { name: 'computer', viewport: { width: 1366, height: 768 }, isMobile: false, cpu: 1, net: null },
];
const browser = await chromium.launch();
const tally = { ok: 0, never: 0 }; const times = []; const versions = new Set();
for (let i = 0; i < runs; i++) {
  const p = PROFILES[i % 2];
  const context = await browser.newContext({ viewport: p.viewport, isMobile: p.isMobile });
  for (const visit of ['first', 'repeat']) {
    const page = await context.newPage();
    const cdp = await context.newCDPSession(page);
    await cdp.send('Network.enable');
    if (p.net) await cdp.send('Network.emulateNetworkConditions', { offline: false, ...p.net });
    if (p.cpu > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: p.cpu });
    const open = new Map(); const bad = [];
    page.on('request', (q) => open.set(q, 1));
    page.on('requestfinished', (q) => open.delete(q));
    page.on('requestfailed', (q) => { open.delete(q); if (q.url().includes('/assets/')) bad.push(`${q.url().split('/').pop()} ${q.failure()?.errorText}`); });
    const from = Date.now();
    try {
      await page.goto(url, { waitUntil: 'commit', timeout: 30_000 });
      await page.locator(READY).first().waitFor({ state: 'visible', timeout: 25_000 });
      tally.ok += 1; times.push(Date.now() - from);
      versions.add(await page.evaluate(() => [...document.scripts].map((s) => s.src).find((s) => /\/index-/.test(s))));
    } catch (e) {
      tally.never += 1;
      console.log(`NEVER ${p.name} ${visit} #${i}: ${String(e).split('\n')[0]}; waits for ${[...open.keys()].map((q) => q.url().split('/').pop()).slice(0, 80).join(' ')}; text ${(await page.locator('body').innerText().catch(() => '?')).slice(0, 200)}`);
    }
    if (bad.length) console.log(`FAILED FILES ${p.name} ${visit} #${i}: ${bad.slice(0, 10).join(', ')}`);
    await page.close();
    await new Promise((r) => setTimeout(r, 1200));
  }
  await context.close();
}
times.sort((a, b) => a - b);
console.log(`TALLY ${url} ${JSON.stringify(tally)} middle ${times[times.length >> 1]} slowest ${times.slice(-4).join(' ')} versions ${[...versions].join(' ')}`);
await browser.close();
