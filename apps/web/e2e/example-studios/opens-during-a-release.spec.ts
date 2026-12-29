import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test, expect, type Page } from '@playwright/test';

/**
 * Bug, 29 Dec 2026: someone who opened an example studio on opalswift.com in the seconds a release
 * was going out got a blank page that stayed blank. The page was new, one of its files hadn't
 * arrived, the site answered with the home page in the file's place, and the browser kept that.
 *
 * Here a file is "not there yet" by giving the browser this site's own answer for a file it doesn't
 * have, so the test fails both when the example doesn't recover and when that answer is wrong.
 */
const EXAMPLES: Record<string, string> = {
  // example studio → a website page whose button opens it
  dance: '/dance-teacher',
  appointments: '/beautician',
  therapist: '/therapist',
  trainer: '/personal-trainer',
  photographer: '/photographer',
};
/** The app's "Something went wrong" page (components/RouteErrorFallback.tsx). */
const ERROR_PAGE = '[role="alert"] h1';
const MISSING = 'assets/not-there-yet.js';

/**
 * Files matching `late` don't exist while `isLate(opens, url)` says so. `opens` counts how many times
 * the example's page has been opened.
 */
async function release(page: Page, id: string, isLate: (opens: number, url: string) => boolean) {
  const seen = { opens: 0, missing: 0 };
  const notThere = await page.request.get(`/try/${id}/${MISSING}`);
  const answer = { status: notThere.status(), headers: notThere.headers(), body: await notThere.body() };
  // Already unpacked, so no longer in the encoding or length it was sent with.
  delete answer.headers['content-encoding'];
  delete answer.headers['content-length'];
  delete answer.headers['transfer-encoding'];
  await page.route(`**/try/${id}/**`, async (route) => {
    const request = route.request();
    if (request.method() !== 'GET') return route.continue();
    if (request.resourceType() === 'document') seen.opens += 1;
    if (!isLate(seen.opens, request.url())) return route.continue();
    seen.missing += 1;
    return route.fulfill(answer);
  });
  return seen;
}

/** Every time the error page is on screen, even for a moment, in any frame of the page. */
async function noteErrorPages(page: Page) {
  const shown: string[] = [];
  page.on('console', (message) => { if (message.text() === 'error page shown') shown.push(message.text()); });
  await page.addInitScript((errorPage) => {
    new MutationObserver(() => { if (document.querySelector(errorPage)) console.log('error page shown'); })
      .observe(document, { childList: true, subtree: true });
  }, ERROR_PAGE);
  return shown;
}

async function openExample(page: Page, id: string, lang: string) {
  await page.goto(`${EXAMPLES[id]}?lang=${lang}`);
  await page.locator('.hero-cta .try-btn').click();
}

async function isOpen(page: Page, lang: string) {
  await expect(page.locator('.try-loading')).toBeHidden({ timeout: 45_000 });
  const example = page.frameLocator('.try-frame');
  await expect(example.locator('#root main').first()).toContainText(lang === 'he' ? /[\u0590-\u05FF]{3}/ : /[A-Za-z]{3}/, { timeout: 30_000 });
  // The example signs its user in after the first drawing, and could change language then.
  await page.waitForTimeout(1000);
  await expect(example.locator('html')).toHaveAttribute('dir', lang === 'he' ? 'rtl' : 'ltr');
  await expect(example.locator(ERROR_PAGE)).toHaveCount(0);
}

test('a file an example studio does not have is a real 404 that nobody keeps', async ({ request }) => {
  for (const path of [`/try/dance/${MISSING}`, '/try/nothing/index.html']) {
    const answer = await request.get(path);
    expect(answer.status(), path).toBe(404);
    expect(answer.headers()['cache-control'], path).toContain('no-store');
  }
});

/**
 * The site as a browser met it during the 14:47 UTC release on 29 Dec 2026: for its first few seconds
 * the example's files were answered by the version before, which sent its home page in their place, to
 * be kept for 4 hours. A real server, because the browser's own copies are what this is about.
 *
 * `wrong` says which files are answered that way now. `nextRelease` is a later release: the same
 * examples built from another commit, so the page names another folder.
 */
async function siteThatSentWrongFiles(site: string, wrong: RegExp) {
  const state = { wrong: wrong as RegExp | null, sentWrong: 0, nextRelease: false };
  const NEXT = 'nextcommit';
  let commit = '';
  const server = createServer((request, reply) => {
    void (async () => {
      const path = request.url ?? '/';
      const isWrong = state.wrong?.test(path) ?? false;
      const answer = await fetch(site + (isWrong ? '/' : path.replace(NEXT, commit)), { redirect: 'manual' });
      const headers = Object.fromEntries([...answer.headers].filter(([name]) => !/^(content-(encoding|length)|transfer-encoding|connection)$/.test(name)));
      // opalswift.com's setting for scripts and styles.
      if (/\.(js|css)(\?|$)/.test(path) && answer.status === 200) headers['cache-control'] = 'public, max-age=14400, must-revalidate';
      let body = Buffer.from(await answer.arrayBuffer());
      if (!isWrong && /^\/try\/\w+\/(\?|$)/.test(path)) {
        commit = /\/assets\/([\w-]+)\//.exec(body.toString())?.[1] ?? '';
        if (state.nextRelease) body = Buffer.from(body.toString().replaceAll(`/assets/${commit}/`, `/assets/${NEXT}/`).replace('reopen.js?v=', 'reopen.js?v=next'));
        delete headers.etag;
      }
      if (isWrong) state.sentWrong += 1;
      reply.writeHead(answer.status, headers);
      reply.end(body);
    })().catch(() => reply.destroy());
  });
  await new Promise<void>((done) => server.listen(0, done));
  return { state, address: `http://localhost:${(server.address() as AddressInfo).port}`, close: () => { server.closeAllConnections(); server.close(); } };
}

for (const id of Object.keys(EXAMPLES)) {
  test(`${id}: a browser that kept wrong files asks again and opens it by itself`, async ({ page, baseURL }, info) => {
    const lang = info.project.metadata.lang as string;
    // Every version has a reopen.js, so that one is never answered with something else.
    const site = await siteThatSentWrongFiles(baseURL as string, /^\/try\/\w+\/assets\/.*\.(js|css)$/);
    try {
      await page.goto(`${site.address}${EXAMPLES[id]}?lang=${lang}`);
      await page.locator('.hero-cta .try-btn').click();
      await expect.poll(() => site.state.sentWrong, { timeout: 20_000 }).toBeGreaterThan(20);
      await expect(page.locator('.try-loading')).toBeVisible();
      site.state.wrong = null;
      await isOpen(page, lang);
    } finally {
      site.close();
    }
  });

  test(`${id}: a browser stuck since 29 Dec, with every file wrong, opens it after the next release`, async ({ page, baseURL }, info) => {
    const lang = info.project.metadata.lang as string;
    const site = await siteThatSentWrongFiles(baseURL as string, /^\/try\/\w+\/.*\.(js|css)(\?|$)/);
    try {
      await page.goto(`${site.address}${EXAMPLES[id]}?lang=${lang}`);
      await page.locator('.hero-cta .try-btn').click();
      await expect.poll(() => site.state.sentWrong, { timeout: 20_000 }).toBeGreaterThan(20);
      site.state.wrong = null;
      // The kept copies are used, so without a new release opening it again changes nothing.
      await page.reload();
      await page.locator('.hero-cta .try-btn').click();
      await page.waitForTimeout(3000);
      await expect(page.locator('.try-loading')).toBeVisible();
      site.state.nextRelease = true;
      await page.reload();
      await page.locator('.hero-cta .try-btn').click();
      await isOpen(page, lang);
    } finally {
      site.close();
    }
  });

  test(`${id}: opened before its files have arrived, it opens by itself`, async ({ page }, info) => {
    const lang = info.project.metadata.lang as string;
    // Twice in a row, one of the scripts the page starts with (not the first, as it happened live).
    const seen = await release(page, id, (opens, url) => opens <= 2 && /\/react-vendor-[^/]+\.js$/.test(url));
    await openExample(page, id, lang);
    await expect(page.locator('.try-loading')).toBeVisible();
    await isOpen(page, lang);
    expect(seen.opens).toBe(3);
    expect(seen.missing).toBeGreaterThanOrEqual(2);
  });

  test(`${id}: its first page and wording arrive later than the files it starts with, and no error shows`, async ({ page }, info) => {
    const lang = info.project.metadata.lang as string;
    const shown = await noteErrorPages(page);
    const start = await (await page.request.get(`/try/${id}/`)).text();
    const seen = await release(page, id, (opens, url) => {
      const file = /\/assets\/.*\.(js|css)$/.exec(url)?.[0];
      return opens <= 3 && !!file && !start.includes(file);
    });
    await openExample(page, id, lang);
    await expect.poll(() => seen.opens, { timeout: 30_000 }).toBe(4);
    await isOpen(page, lang);
    expect(seen.missing).toBeGreaterThanOrEqual(3);
    expect(shown).toEqual([]);
  });

  // When everything is late, the wording holds up the first drawing and hides what a single page does.
  test(`${id}: a single file it loads after the start can be late, and no error shows`, async ({ page, context }, info) => {
    test.setTimeout(150_000);
    const lang = info.project.metadata.lang as string;
    const address = `/try/${id}/index.html?lang=${lang}#/admin`;
    const start = await (await page.request.get(`/try/${id}/`)).text();
    const after = new Set<string>();
    page.on('request', (request) => {
      const file = /\/assets\/.*\.js$/.exec(request.url())?.[0];
      if (file && !start.includes(file)) after.add(file);
    });
    await page.goto(address);
    await expect(page.locator('#root main').first()).toBeVisible({ timeout: 30_000 });
    await page.waitForLoadState('networkidle');
    expect([...after].join(' ')).toContain('Dashboard');

    // The pages themselves, and some of the hundred or so smaller files they share.
    const files = [...after].filter((file, n) => n % 12 === 0 || /\/\w*(Dashboard|Page|Layout|Route)-/.test(file));
    const wrong: string[] = [];
    const next = async () => {
      for (let file = files.shift(); file; file = files.shift()) {
        const late = file;
        const tab = await context.newPage();
        const shown = await noteErrorPages(tab);
        // Not there at the first two openings: the second one has to wait before it tries again.
        const seen = await release(tab, id, (opens, url) => opens <= 2 && url.endsWith(late));
        await tab.goto(address);
        const opened = await expect.poll(() => seen.opens, { timeout: 20_000 }).toBe(3).then(() => true, () => false);
        const main = await tab.locator('#root main').first().waitFor({ timeout: 20_000 }).then(() => true, () => false);
        if (!opened || !main || shown.length) wrong.push(`${late}: opened ${seen.opens}x, page ${main ? 'there' : 'missing'}, error page ${shown.length ? 'shown' : 'never'}`);
        await tab.close();
      }
    };
    await Promise.all([next(), next(), next(), next(), next()]);
    expect(wrong).toEqual([]);
  });

  test(`${id}: already open when a release takes its files away, the next page still opens`, async ({ page }, info) => {
    const lang = info.project.metadata.lang as string;
    let released = false;
    const seen = await release(page, id, (opens, url) => released && opens === 1 && url.endsWith('.js'));
    await openExample(page, id, lang);
    await isOpen(page, lang);
    expect(seen.opens).toBe(1);
    released = true;
    const frame = page.frames().find((f) => f.url().includes(`/try/${id}/`));
    await frame?.evaluate(() => { window.location.hash = '#/admin/settings'; });
    await expect.poll(() => seen.opens, { timeout: 30_000 }).toBe(2);
    await isOpen(page, lang);
    expect(frame?.url()).toContain('/admin/settings');
  });
}
