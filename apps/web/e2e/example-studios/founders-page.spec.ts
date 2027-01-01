import { test, expect, type Page } from '@playwright/test';

/**
 * opalswift.com/founders: the email is saved as soon as it is typed, the privacy policy is needed
 * to finish, a failed save keeps what was typed, and a second press sends nothing more.
 * What the server does with it: apps/marketing/test/start.test.mjs.
 */
type Sent = { email: string; agreed: boolean; news: boolean; name?: string; phone?: string; page: string };

async function open(page: Page, answers: number[] = []) {
  const sent: Sent[] = [];
  await page.route('**/api/start', async (route) => {
    sent.push(route.request().postDataJSON() as Sent);
    const status = answers.shift() ?? 200;
    await route.fulfill({ status, json: { ok: status === 200 } });
  });
  await page.goto('/founders');
  return sent;
}

test('the typed email is saved before any button, then the whole sign-up once', async ({ page }) => {
  const sent = await open(page);
  await page.locator('#f-email').fill('maya@example.com');
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0]).toMatchObject({ email: 'maya@example.com', agreed: false, news: false, page: 'founders' });
  expect(sent[0].name).toBeUndefined();

  await page.locator('#f-send').click();
  await expect(page.locator('#agree-error')).toBeVisible();
  await expect(page.locator('#f-agree')).toBeFocused();
  expect(sent).toHaveLength(1);

  await page.locator('#f-name').fill('Maya');
  await page.locator('#f-phone').fill('050-0000000');
  await page.locator('#f-agree').check();
  await page.locator('#f-send').dblclick();
  await expect(page.locator('#done')).toBeFocused();
  expect(sent).toHaveLength(2);
  expect(sent[1]).toMatchObject({ name: 'Maya', phone: '050-0000000', agreed: true, news: false });
  await expect(page.locator('#f-open')).toHaveAttribute('href', /signup\?from=founders&lang=(en|he)#email=maya%40example\.com$/);
});

test('a mistyped email is pointed out, and a failed save says so and can be tried again', async ({ page }) => {
  const sent = await open(page, [200, 502]);
  await page.locator('#f-email').fill('maya@example');
  await page.locator('#f-agree').check();
  await page.locator('#f-send').click();
  await expect(page.locator('#email-error')).toBeVisible();
  expect(sent).toHaveLength(0);

  await page.locator('#f-email').fill('maya@example.com');
  await page.locator('#f-news').check();
  await expect.poll(() => sent.length).toBe(1);
  await page.locator('#f-send').click();
  await expect(page.locator('#send-error')).toBeVisible();
  await expect(page.locator('#f-email')).toHaveValue('maya@example.com');
  await page.locator('#f-send').click();
  await expect(page.locator('#done')).toBeVisible();
  expect(sent[2]).toMatchObject({ agreed: true, news: true });
});
