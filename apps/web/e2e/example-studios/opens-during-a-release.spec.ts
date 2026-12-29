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
}

test('a file an example studio does not have is a real 404 that nobody keeps', async ({ request }) => {
  for (const path of [`/try/dance/${MISSING}`, '/try/nothing/index.html']) {
    const answer = await request.get(path);
    expect(answer.status(), path).toBe(404);
    expect(answer.headers()['cache-control'], path).toContain('no-store');
  }
});

for (const id of Object.keys(EXAMPLES)) {
  test(`${id}: opened before its files have arrived, it opens by itself`, async ({ page }, info) => {
    const lang = info.project.metadata.lang as string;
    // Twice in a row, one of the scripts the page starts with (not the first, as it happened live).
    const seen = await release(page, id, (opens, url) => opens <= 2 && /\/assets\/react-vendor-[^/]+\.js$/.test(url));
    await openExample(page, id, lang);
    await expect(page.locator('.try-loading')).toBeVisible();
    await isOpen(page, lang);
    expect(seen.opens).toBe(3);
    expect(seen.missing).toBeGreaterThanOrEqual(2);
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
