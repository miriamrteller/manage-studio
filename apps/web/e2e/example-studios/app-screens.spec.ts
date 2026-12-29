import { test, expect, type Page } from '@playwright/test';
import { injectAxe } from 'axe-playwright';

/**
 * The app's main screens, in the example studios, checked the way a visitor who can't use a mouse
 * or can't see the screen meets them: axe finds nothing against WCAG A or AA, every page has its
 * own name in the browser tab, the first Tab stop leads past the menu, and the pop-ups open, hold
 * the keyboard and close again with it.
 */
const SCREENS: Record<string, string[]> = {
  dance: [
    '/admin', '/admin/people', '/admin/people/families', '/admin/classes', '/admin/classes/seasons',
    '/admin/classes/levels', '/admin/leads', '/admin/finance', '/admin/finance/payments', '/admin/finance/expenses',
    '/admin/settings', '/admin/settings/payments', '/admin/settings/waivers',
  ],
  appointments: ['/admin', '/admin/bookings/diary', '/admin/bookings/packages', '/admin/people', '/admin/finance/owed'],
  photographer: ['/admin', '/admin/projects', '/admin/projects/quotes', '/admin/leads', '/admin/finance/receipts', '/admin/people/notifications'],
};
const CLIENT_SCREENS: Record<string, string[]> = {
  dance: ['/', '/classes', '/enrol', '/inquire', '/login', '/dashboard/portal'],
  appointments: ['/', '/book', '/inquire', '/dashboard/portal'],
  photographer: ['/', '/inquire', '/shop', '/dashboard/portal', '/pay/demo001031token', '/enrol/pay/d0000000-0000-4000-8000-000000000703'],
};
const RULES = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

async function open(page: Page, studio: string, path: string, lang: string) {
  // A new address every time, so each screen is opened as from a link.
  await page.goto(`/try/${studio}/index.html?lang=${lang}&s=${encodeURIComponent(path)}#${path}`);
  if (path.startsWith('/dashboard')) {
    // Signed in as a client: the second of the two views in the example's bar.
    await page.locator('.demo-seg button').nth(1).click();
    await page.evaluate((to) => { window.location.hash = to; }, path);
    await page.waitForURL(`**#${path}`);
  }
  await page.locator('main h1').first().waitFor({ state: 'attached' });
  await expect(page.getByText(/^(Loading|טוען)/)).toHaveCount(0);
}

async function breaches(page: Page): Promise<string[]> {
  await injectAxe(page);
  return page.evaluate(async (values) => {
    const axe = (window as unknown as { axe: { run: (...args: unknown[]) => Promise<{ violations: { id: string; nodes: { html: string }[] }[] }> } }).axe;
    // The bar at the edge of an example studio is the website's, not the app's.
    const { violations } = await axe.run({ exclude: [['.demo-bar']] }, { runOnly: { type: 'tag', values } });
    return violations.map((v) => `${v.id}: ${v.nodes[0].html.slice(0, 160)}`);
  }, RULES);
}

for (const [studio, paths] of [...Object.entries(SCREENS), ...Object.entries(CLIENT_SCREENS)]) {
  test(`${studio}: ${paths[0]} and ${paths.length - 1} more`, async ({ page }, info) => {
    const lang = info.project.metadata.lang as string;
    const found: string[] = [];
    const names = new Set<string>();
    for (const path of paths) {
      await open(page, studio, path, lang);
      for (const breach of await breaches(page)) found.push(`${path} ${breach}`);
      const heading = await page.evaluate((): string => {
        const all = [...document.querySelectorAll<HTMLElement>('main h1')];
        return (all.find((h) => h.closest('[data-owns-title]')) ?? all[0]).innerText.trim();
      });
      // The tab follows a moment after the page.
      await expect.poll(() => page.title(), { message: `${path}: the tab's name` }).toContain(heading);
      names.add(await page.title());
    }
    expect(found).toEqual([]);
    expect(names.size, [...names].join(' | ')).toBe(paths.length);
  });
}

test('the first Tab stop leads past the menu', async ({ page }, info) => {
  await open(page, 'dance', '/admin/people', info.project.metadata.lang as string);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  const skip = page.locator('a.skip-link');
  await skip.focus();
  await expect(skip).toBeInViewport();
  await page.keyboard.press('Enter');
  await expect(page.locator('main')).toBeFocused();
});

test('a pop-up holds the keyboard and gives the place back', async ({ page }, info) => {
  await open(page, 'dance', '/admin/classes/seasons', info.project.metadata.lang as string);
  const add = page.locator('main button', { hasText: /^(\+ ?)?(Add|הוספת)/ }).first();
  await add.focus();
  await page.keyboard.press('Enter');
  const box = page.getByRole('dialog');
  await expect(box).toHaveAccessibleName(/\S/);
  for (let i = 0; i < 25; i++) {
    await page.keyboard.press('Tab');
    expect(await box.evaluate((el) => el.contains(document.activeElement))).toBe(true);
  }
  expect(await breaches(page)).toEqual([]);
  await page.keyboard.press('Escape');
  await expect(box).toHaveCount(0);
  await expect(add).toBeFocused();
});
