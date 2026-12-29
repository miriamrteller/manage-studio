import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';

type Session = Awaited<ReturnType<BrowserContext['storageState']>>;

/**
 * Every page, for every kind of studio, before a release goes live.
 *
 * Reads the app's own router, so a new page is covered the day it is added.
 * For each seeded studio (dance, art class, photographer, sofer, therapist) it
 * signs in as that studio's owner and opens every admin page, then opens every
 * "Add / New / Create" form on that page and closes it again (nothing is saved).
 * It also opens every public page of every studio, and the parent's portal.
 *
 * A page fails when:
 *   - it shows the "Something went wrong" crash screen, or
 *   - the browser throws an uncaught error, or
 *   - a database call fails in a way that means broken code: a server error
 *     (5xx), a malformed query (400: a column or table the code asks for is
 *     missing) or a database function that does not exist (404 on /rpc/).
 *
 * One test per page, so a failure names the page and a stuck page fails in
 * minutes, not at the job limit. Each studio's owner signs in once per worker
 * (beforeAll), accepts the first-visit terms and closes the "What's new"
 * window as an owner would, and every page test reuses that session.
 *
 * Needs a throwaway Supabase with every migration and the seed files
 * (see the e2e-flows / full-flows jobs in .github/workflows). Edge Functions
 * are not served there, so calls to /functions/v1 are not judged.
 *
 *   PLAYWRIGHT_EVERY_PAGE=1 PLAYWRIGHT_ROOT_HOST=localhost:4173 \
 *     pnpm --filter web exec playwright test e2e/every-page.spec.ts --project=chromium
 */

const here = dirname(fileURLToPath(import.meta.url));
const ROOT_HOST = process.env.PLAYWRIGHT_ROOT_HOST || 'localhost:4173';
const PASSWORD = process.env.E2E_ADMIN_PASSWORD ?? 'devPassword123';

/** Seeded studios and their owners (supabase/seed*.sql). */
const STUDIOS: { subdomain: string; owner: string; superAdmin?: boolean }[] = [
  { subdomain: 'creativeballet', owner: 'admin@opalswift.com', superAdmin: true },
  { subdomain: 'artclass', owner: 'owner@artclass.test' },
  { subdomain: 'photographer', owner: 'owner@photographer.test' },
  { subdomain: 'sofer', owner: 'owner@sofer.test' },
  { subdomain: 'therapist', owner: 'owner@therapist.test' },
];

const PUBLIC_PAGES = ['/', '/classes', '/login', '/signup', '/enrol', '/trial', '/book', '/inquire', '/shop'];
const PARENT_PAGES = ['/dashboard/portal'];

/** Static routes from the router, by guard. Redirects and :param pages are left out. */
function routesFrom(guard: 'AdminRoute' | 'SuperAdminRoute'): string[] {
  const router = readFileSync(join(here, '../src/router.tsx'), 'utf8');
  const out = new Set<string>();
  const re = /\{\s*path:\s*["']([^"']+)["'],\s*element:\s*<(\w+)/g;
  for (const m of router.matchAll(re)) {
    const [, path, element] = m;
    if (element !== guard) continue;
    if (path.includes(':') || path.includes('*')) continue;
    if (path.startsWith('admin/dev') || path.includes('/callback')) continue;
    out.add(`/${path}`);
  }
  return [...out];
}

const ADMIN_PAGES = routesFrom('AdminRoute');
const PLATFORM_PAGES = routesFrom('SuperAdminRoute');

const enStrings = JSON.parse(readFileSync(join(here, '../src/i18n/en.json'), 'utf8'));
const heStrings = JSON.parse(readFileSync(join(here, '../src/i18n/he.json'), 'utf8'));
const CRASH_TITLES = [
  enStrings.errors.page_crashed_title,
  heStrings.errors.page_crashed_title,
  enStrings.errors.app_crashed_title,
  heStrings.errors.app_crashed_title,
].filter(Boolean) as string[];

const OPEN_FORM =
  /^(\+\s*)?(add|new|create|הוסף|הוספת|חדש|חדשה|צור|יצירת)(?=[\s/]|$)|\s(חדש|חדשה)$/i;

/** Collects everything that went wrong while the page was open. */
function watch(page: Page): { problems: string[] } {
  const state = { problems: [] as string[] };
  page.on('pageerror', (err) => state.problems.push(`uncaught error: ${err.message}`));
  page.on('response', (res) => {
    const url = res.url();
    if (!url.includes('/rest/v1/')) return;
    const status = res.status();
    const rpcMissing = status === 404 && url.includes('/rest/v1/rpc/');
    if (status >= 500 || status === 400 || rpcMissing) {
      const path = new URL(url).pathname;
      state.problems.push(`database call ${status}: ${res.request().method()} ${path}`);
    }
  });
  return state;
}

async function expectNoCrash(page: Page): Promise<void> {
  for (const title of CRASH_TITLES) {
    await expect(page.getByRole('heading', { name: title, exact: true }), 'crash screen').toHaveCount(0);
  }
}

/**
 * Words never stick out of their button (daily tester, 29 Dec 2026: Diary > Move times were
 * wider than their buttons, because the grid counted columns by the screen, not its box).
 * Measures the text itself, so hit-area extensions and screen-reader text don't count.
 */
async function expectTextFitsButtons(page: Page, where: string): Promise<void> {
  const sticking = await page.evaluate(() =>
    [...document.querySelectorAll('main button, main [role="tab"], main a[role="button"]')]
      .filter((el) => {
        const box = el.getBoundingClientRect();
        if (!box.width || !box.height || getComputedStyle(el).visibility === 'hidden') return false;
        const range = document.createRange();
        range.selectNodeContents(el);
        const text = [...range.getClientRects()].filter((r) => r.width > 0);
        if (!text.length) return false;
        const left = Math.min(...text.map((r) => r.left));
        const right = Math.max(...text.map((r) => r.right));
        return left < box.left - 1 || right > box.right + 1;
      })
      .map((el) => `"${(el.textContent ?? '').trim().slice(0, 40)}"`),
  );
  expect(sticking, `${where}: text sticks out of its button`).toEqual([]);
}

async function settle(page: Page, timeout = 10_000): Promise<void> {
  await page.waitForLoadState('networkidle', { timeout }).catch(() => {});
}

/**
 * Closes any window that opened on its own (such as "What's new"), as a person
 * would, so it cannot cover the page being checked.
 */
async function closeOpenDialogs(page: Page): Promise<void> {
  for (let i = 0; i < 3; i++) {
    const dialog = page.getByRole('dialog').first();
    if (!(await dialog.isVisible().catch(() => false))) return;
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden({ timeout: 3_000 }).catch(() => {});
  }
}

async function signIn(page: Page, host: string, email: string): Promise<void> {
  await page.goto(`http://${host}/login`);
  await page.locator('input[type="email"]').first().fill(email);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('form').getByRole('button', { name: /sign in|התחבר/i }).click();
  await page.waitForURL((url) => !url.pathname.startsWith('/login'), { timeout: 30_000 });
}

/**
 * A studio owner's first visit asks them to accept OpalSwift's terms (once).
 * Accept them as an owner would, so the admin pages behind it can be checked.
 */
async function acceptPlatformTermsIfAsked(page: Page, host: string): Promise<void> {
  await page.goto(`http://${host}/admin`);
  await settle(page);
  // "What's new" can open over the terms step: close it first, as the owner would.
  await closeOpenDialogs(page);
  const gate = page.locator('section[aria-labelledby="platform-terms-title"]');
  if (!(await gate.isVisible().catch(() => false))) return;
  await gate.getByRole('checkbox').check();
  await gate.getByRole('button').last().click();
  await expect(gate, 'accepting the terms did not let the owner in').toBeHidden({ timeout: 15_000 });
}

/** Opens a signed-in page and checks it really opened (not sent back to sign-in). */
async function openSignedIn(page: Page, url: string): Promise<void> {
  await page.goto(url);
  await settle(page);
  await closeOpenDialogs(page);
  expect(new URL(page.url()).pathname, `${url} sent the signed-in user to sign-in`).not.toMatch(/^\/(login|signin)/);
  await expect(page.locator('main, [role="main"]').first(), `${url} shows no page`).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('#platform-terms-title'), `${url} is stuck behind the terms step`).toHaveCount(0);
}

/** Opens each Add/New/Create form on the page and closes it without saving. */
async function openEveryForm(page: Page, state: { problems: string[] }, where: string): Promise<number> {
  let opened = 0;
  const buttons = page.getByRole('button', { name: OPEN_FORM });
  const count = Math.min(await buttons.count(), 8);
  for (let i = 0; i < count; i++) {
    const button = buttons.nth(i);
    if (!(await button.isVisible().catch(() => false)) || !(await button.isEnabled().catch(() => false))) continue;
    const name = (await button.textContent())?.trim() ?? `button ${i}`;
    const clicked = await button.click({ timeout: 5_000 }).then(() => true, () => false);
    if (clicked) opened++;
    await settle(page, 5_000);
    await expectNoCrash(page);
    expect(state.problems, `${where} → "${name}"`).toEqual([]);
    await closeOpenDialogs(page);
    // Some forms are full pages: go back to where we were.
    if (new URL(page.url()).pathname !== where) {
      await page.goto(page.url().replace(new URL(page.url()).pathname, where));
      await settle(page, 5_000);
      await closeOpenDialogs(page);
    }
  }
  return opened;
}

/** Signs the owner in once, gets past first-visit steps, and saves the session. */
async function ownerSession(browser: Browser, host: string, email: string): Promise<Session> {
  const context = await browser.newContext();
  const page = await context.newPage();
  await signIn(page, host, email);
  await acceptPlatformTermsIfAsked(page, host);
  await page.goto(`http://${host}/admin`);
  await settle(page);
  await closeOpenDialogs(page);
  const session = await context.storageState();
  await context.close();
  return session;
}

/** A page in a fresh browser context that carries the signed-in session. */
async function signedInPage(browser: Browser, session: Session | undefined): Promise<Page> {
  if (!session) throw new Error('sign-in in beforeAll did not finish');
  const context = await browser.newContext({ storageState: session });
  return context.newPage();
}

test.describe('Every page, every kind of studio', () => {
  test.skip(process.env.PLAYWRIGHT_EVERY_PAGE !== '1', 'Set PLAYWRIGHT_EVERY_PAGE=1 (needs the throwaway Supabase)');
  test.describe.configure({ mode: 'parallel' });
  // Well under the job limit: one page and its forms, even with a retry.
  test.setTimeout(120_000);

  test('the router has pages to check', () => {
    expect(ADMIN_PAGES.length).toBeGreaterThan(20);
  });

  for (const studio of STUDIOS) {
    const host = `${studio.subdomain}.${ROOT_HOST}`;

    test(`${studio.subdomain}: public pages`, async ({ page }) => {
      const state = watch(page);
      for (const path of PUBLIC_PAGES) {
        await page.goto(`http://${host}${path}`);
        await settle(page);
        await expectNoCrash(page);
        expect(state.problems, `${studio.subdomain} ${path}`).toEqual([]);
      }
    });

    test.describe(`${studio.subdomain} admin`, () => {
      let session: Session | undefined;
      test.beforeAll(async ({ browser }) => {
        test.setTimeout(120_000);
        session = await ownerSession(browser, host, studio.owner);
      });

      const pages = studio.superAdmin ? [...ADMIN_PAGES, ...PLATFORM_PAGES] : ADMIN_PAGES;
      for (const path of pages) {
        test(`${studio.subdomain} ${path}`, async ({ browser }) => {
          const page = await signedInPage(browser, session);
          const state = watch(page);
          await openSignedIn(page, `http://${host}${path}`);
          await expectNoCrash(page);
          expect(state.problems, `${studio.subdomain} ${path}`).toEqual([]);
          await expectTextFitsButtons(page, `${studio.subdomain} ${path}`);
          await openEveryForm(page, state, path);
          await page.context().close();
        });
      }
    });
  }

  test.describe('creativeballet parent', () => {
    const host = `creativeballet.${ROOT_HOST}`;
    let session: Session | undefined;
    test.beforeAll(async ({ browser }) => {
      test.setTimeout(120_000);
      const context = await browser.newContext();
      const page = await context.newPage();
      await signIn(page, host, 'parent@ballet.test');
      session = await context.storageState();
      await context.close();
    });

    for (const path of PARENT_PAGES) {
      test(`parent ${path}`, async ({ browser }) => {
        const page = await signedInPage(browser, session);
        const state = watch(page);
        await openSignedIn(page, `http://${host}${path}`);
        await expectNoCrash(page);
        expect(state.problems, `parent ${path}`).toEqual([]);
        await page.context().close();
      });
    }
  });
});
