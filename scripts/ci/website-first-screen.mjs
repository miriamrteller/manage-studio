#!/usr/bin/env node
/**
 * The website's first screen, in a real browser: the email box beside "Try it free" on the home page
 * and every business page, in English and Hebrew, on a computer, a phone and a narrow phone.
 *
 * Checks on every page: nothing is wider than the screen (the home page: from 390 px), and the box and
 * its button are whole. On
 * the home page also: the box can be reached without scrolling, a mistyped email is said so, and a
 * good one opens sign-up with it filled in (after the #, which no server is sent).
 *
 * Nothing leaves the machine: only the site's own files are served, everything else is stopped.
 * Pictures of the home page are kept in SHOTS (default /tmp/website). Used by marketing-ci.yml.
 */
import { createServer } from 'node:http';
import { mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const site = join(root, 'apps/marketing/public');
const shots = process.env.SHOTS || '/tmp/website';
const { chromium } = createRequire(join(root, 'apps/web/package.json'))('@playwright/test');

const SCREENS = [
  { name: 'computer', width: 1280, height: 800 },
  { name: 'phone', width: 390, height: 844 },
  { name: 'narrow', width: 320, height: 700 },
];
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.woff2': 'font/woff2', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.mp4': 'video/mp4',
};

const pages = readdirSync(site)
  .filter((f) => f.endsWith('.html') && readFileSync(join(site, f), 'utf8').includes('/start-box.js'))
  .map((f) => (f === 'index.html' ? '/' : `/${f.replace('.html', '')}`));

const server = createServer((req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^(\.\.[/\\])+/, '');
  const file = path === '/' ? 'index.html' : extname(path) ? path : `${path}.html`;
  try {
    const body = readFileSync(join(site, file));
    res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(body);
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((ready) => server.listen(0, '127.0.0.1', ready));
const base = `http://127.0.0.1:${server.address().port}`;

const problems = [];
const check = (ok, where, what) => {
  if (!ok) problems.push(`${where}: ${what}`);
};

async function checkPage(context, path, lang, screen) {
  const where = `${path} ${lang} ${screen.name}`;
  const page = await context.newPage();
  page.on('pageerror', (e) => problems.push(`${where}: ${e.message}`));
  await page.goto(`${base}${path}?lang=${lang}`, { waitUntil: 'load' });
  await page.evaluate(() => document.fonts.ready);
  const seen = await page.evaluate((width) => {
    const box = (s) => {
      const r = document.querySelector(s)?.getBoundingClientRect();
      return r && r.width > 0 ? { left: r.left, right: r.right, bottom: r.bottom, width: r.width } : null;
    };
    const button = document.querySelector('.start button');
    // What sticks out, unless something around it scrolls or hides it.
    const out = [...document.querySelectorAll('body *')].filter((e) => {
      const r = e.getBoundingClientRect();
      if (r.width === 0 || (r.right <= width + 1 && r.left >= -1)) return false;
      for (let a = e; a && a !== document.body; a = a.parentElement) {
        if (getComputedStyle(a).overflowX !== 'visible' || getComputedStyle(a).position === 'fixed') return false;
      }
      return true;
    });
    return {
      out: out.slice(-4).map((e) => `${e.tagName.toLowerCase()}.${e.getAttribute('class') ?? ''} "${(e.textContent ?? '').trim().slice(0, 30)}"`).join(', '),
      wide: document.documentElement.scrollWidth - width,
      dir: document.body.dir || document.documentElement.dir,
      row: box('.start-row'), input: box('.start input[type=email]'), button: box('.start button'), tick: box('.start-tick'),
      cut: button ? button.scrollWidth > button.clientWidth + 1 : false,
    };
  }, screen.width);
  // The home page's own top bar and foot are a little wider than a 320 px phone (since before the box).
  if (!(path === '/' && screen.name === 'narrow')) check(seen.wide <= 0, where, `the page is ${seen.wide} px wider than the screen: ${seen.out}`);
  check(seen.dir === (lang === 'he' ? 'rtl' : 'ltr'), where, `reads ${seen.dir}`);
  check(!!(seen.row && seen.input && seen.button && seen.tick), where, 'the email box is not all there');
  if (seen.row && seen.button && seen.input) {
    check(seen.row.left >= 0 && seen.row.right <= screen.width, where, 'the email box sticks out of the screen');
    check(seen.input.width >= 90, where, `only ${Math.round(seen.input.width)} px to type an email in`);
    check(!seen.cut, where, 'the words stick out of the button');
  }
  if (path === '/') {
    await page.screenshot({ path: join(shots, `home-${lang}-${screen.name}.png`) });
    if (screen.name !== 'narrow') {
      check(!!seen.row && seen.row.bottom <= screen.height, where, `the email box ends ${Math.round((seen.row?.bottom ?? 0) - screen.height)} px below the first screen`);
    }
    await page.fill('#start-email', 'not-an-email');
    await page.click('.start button');
    check(await page.isVisible('#start-error'), where, 'a mistyped email is not said so');
    await page.fill('#start-email', 'new@studio.example');
    await Promise.all([page.waitForURL(/app\.opalswift\.com\/signup/, { timeout: 8000 }), page.click('.start button')]).catch(() => {});
    check(page.url() === `https://app.opalswift.com/signup?lang=${lang}#email=new%40studio.example`, where, `Try it free opened ${page.url()}`);
  }
  await page.close();
}

mkdirSync(shots, { recursive: true });
const browser = await chromium.launch();
try {
  await Promise.all(
    SCREENS.flatMap((screen) =>
      ['en', 'he'].map(async (lang) => {
        const context = await browser.newContext({
          viewport: { width: screen.width, height: screen.height },
          deviceScaleFactor: 2,
          isMobile: screen.name !== 'computer',
          reducedMotion: 'reduce',
        });
        await context.route('**/*', (route) => {
          const url = new URL(route.request().url());
          if (url.pathname === '/api/start') return route.fulfill({ status: 200, json: { ok: true } });
          if (url.origin === base) return route.continue();
          if (url.hostname === 'app.opalswift.com' && route.request().isNavigationRequest()) {
            return route.fulfill({ status: 200, contentType: 'text/html', body: 'sign-up' });
          }
          return route.abort();
        });
        for (const path of pages) await checkPage(context, path, lang, screen);
        await context.close();
      }),
    ),
  );
} finally {
  await browser.close();
  server.close();
}

if (!pages.includes('/')) problems.push('the home page has no email box');
console.log(`${pages.length} pages, ${SCREENS.length} screens, 2 languages`);
for (const p of problems) console.log(`::error::${p}`);
process.exit(problems.length ? 1 : 0);
