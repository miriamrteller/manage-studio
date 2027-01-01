import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { test, expect, type Page } from '@playwright/test';
import { injectAxe } from 'axe-playwright';

/**
 * Every page of opalswift.com, opened as a visitor would (English on a computer, Hebrew on a phone):
 * an axe scan with nothing left over, the keyboard path through the home page, and no sideways
 * scrolling on the narrowest screen, which is also what 400% zoom on a computer gives.
 * apps/marketing/test/site-basics.test.mjs checks the same pages' HTML without a browser.
 */
const PUBLIC = fileURLToPath(new URL('../../../marketing/public/', import.meta.url));
const PAGES = readdirSync(PUBLIC)
  .filter((f) => f.endsWith('.html'))
  .map((f) => (f === 'index.html' ? '/' : `/${f.replace(/\.html$/, '')}`));

interface Violation {
  id: string;
  nodes: { target: unknown[] }[];
}

async function violations(page: Page): Promise<string[]> {
  await injectAxe(page);
  const found = await page.evaluate(async () => {
    const { axe } = window as unknown as { axe: { run: (c: Document, o: object) => Promise<{ violations: Violation[] }> } };
    return (await axe.run(document, { resultTypes: ['violations'] })).violations;
  });
  return found.flatMap((v) => v.nodes.map((n) => `${v.id}: ${n.target.join(' ')}`));
}

/** The words the keyboard is on. */
const focused = (page: Page) =>
  page.evaluate(() => (document.activeElement as HTMLElement).innerText.trim() || document.activeElement!.getAttribute('aria-label'));

for (const path of PAGES) {
  test(`${path}: nothing for axe to report, and it fits a 320px screen`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(path, { waitUntil: 'load' });
    expect(await violations(page)).toEqual([]);
    await page.setViewportSize({ width: 320, height: 640 });
    // The page hides anything too wide, so look for what is cut off rather than for a scrollbar.
    const cutOff = await page.evaluate(() =>
      [...document.querySelectorAll('header a, nav a, nav button, main a, main button, main input, main p, h1, h2, h3')]
        .filter((e) => (e as HTMLElement).offsetParent !== null && !e.closest('.skip-links, .tw, [aria-hidden="true"]'))
        .filter((e) => {
          const r = e.getBoundingClientRect();
          return r.width > 1 && (r.left < -1 || r.right > document.documentElement.clientWidth + 1);
        })
        .map((e) => (e as HTMLElement).innerText.slice(0, 60)),
    );
    expect(cutOff).toEqual([]);
  });
}

test('the keyboard can skip to the main part, and shows where it is', async ({ page }, info) => {
  await page.goto('/');
  const he = info.project.metadata.lang === 'he';
  await page.keyboard.press('Tab');
  expect(await focused(page)).toBe(he ? 'דילוג לתוכן הראשי' : 'Skip to main content');
  await page.keyboard.press('Enter');
  await expect(page.locator('main')).toBeFocused();
  await page.keyboard.press('Tab');
  const next = page.locator('main :focus');
  await expect(next).toBeInViewport();
  expect(await next.evaluate((e) => getComputedStyle(e).outlineStyle)).toBe('solid');
});

test('every field on /skins opens with the keyboard', async ({ page }) => {
  await page.goto('/skins');
  const cards = page.locator('.skin-card');
  await expect(cards.locator('a.card-link')).toHaveCount(await cards.count());
  await cards.first().locator('a.card-link').focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/photographer/);
});

test('every top bar link is in view on a phone, with no menu to open', async ({ page }) => {
  for (const width of [320, 375]) {
    await page.setViewportSize({ width, height: 844 });
    for (const lang of ['en', 'he']) {
      await page.goto(`/?lang=${lang}`);
      const links = page.locator('nav .nav-links a, nav .nav-cta a');
      await expect(links).toHaveCount(7);
      for (const link of await links.all()) await expect(link).toBeInViewport({ ratio: 1 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    }
  }
  // A link lands on its section, below the bar and not behind it.
  await page.setViewportSize({ width: 375, height: 844 });
  await page.goto('/?lang=en');
  // The price line and the example's picture are added once they load. Anything added above while the
  // page is moving leaves it short of the section, so wait until the page has stopped growing.
  let height = -1;
  await expect.poll(async () => {
    const before = height;
    height = await page.evaluate(() => document.documentElement.scrollHeight);
    return height === before;
  }, { intervals: [1000], timeout: 20_000 }).toBe(true);
  await page.locator('.nav-links a[href="#faq"]').click();
  const gap = () => page.evaluate(() =>
    document.querySelector('#faq')!.getBoundingClientRect().top - document.querySelector('nav')!.getBoundingClientRect().bottom);
  await expect.poll(gap).toBeLessThan(40);
  expect(await gap()).toBeGreaterThanOrEqual(0);
});

test('when the top bar links do not fit, their row scrolls sideways and the page does not', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 844 });
  for (const lang of ['en', 'he']) {
    await page.goto(`/?lang=${lang}`);
    await page.addStyleTag({ content: '.nav-links a{font-size:22px!important}' }); // a visitor's larger text
    const links = page.locator('.nav-links a');
    await expect(links.first()).toBeInViewport({ ratio: 1 });
    await expect(links.last()).not.toBeInViewport();
    // One row: nothing wrapped.
    expect(new Set(await links.evaluateAll((all) => all.map((a) => Math.round(a.getBoundingClientRect().top)))).size).toBe(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
    // Hebrew scrolls the other way.
    await page.locator('.nav-links').evaluate((row, by) => row.scrollBy({ left: by, behavior: 'instant' }), lang === 'he' ? -2000 : 2000);
    await expect(links.last()).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => window.scrollX)).toBe(0);
    // The keyboard brings a hidden link back into view.
    await links.first().focus();
    await expect(links.first()).toBeInViewport({ ratio: 1 });
  }
});

test('changing the language keeps the keyboard on the language button', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const path of ['/', '/photographer']) {
    await page.goto(`${path}?lang=he`);
    await page.locator('#btn-en').focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.locator('#btn-he')).toBeFocused();
  }
});

test('the contact form says on the page what went wrong, and that it was sent', async ({ page }) => {
  await page.goto('/');
  await page.locator('#cf-name').fill('Test');
  await page.locator('#cf-email').fill('test@example.com');
  await page.locator('#cf-msg').fill('Hello');
  await page.route('**/api/contact', (r) => r.fulfill({ status: 500, json: {} }));
  await page.locator('#contact-form button[type=submit]').click();
  await expect(page.getByRole('alert')).not.toBeEmpty();
  await page.unroute('**/api/contact');
  await page.route('**/api/contact', (r) => r.fulfill({ status: 200, json: { ok: true } }));
  await page.locator('#contact-form button[type=submit]').click();
  await expect(page.locator('#form-success')).toBeFocused();
});
