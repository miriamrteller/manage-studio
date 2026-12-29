import { defineConfig, devices } from '@playwright/test';

/**
 * The website's "Try it" example studios, opened as a visitor would: English on a computer, Hebrew
 * on a phone. The site is served by Cloudflare's own local server (wrangler pages dev), so headers
 * and missing files are answered as on opalswift.com. Build the examples first:
 *
 *   node apps/marketing/scripts/build-try.mjs
 *   pnpm --filter web exec playwright test -c playwright.example-studios.config.ts
 *
 * Run by .github/workflows/marketing-ci.yml.
 */
const port = 8788;

export default defineConfig({
  testDir: './e2e/example-studios',
  fullyParallel: true,
  workers: 2,
  retries: 0,
  timeout: 90_000,
  reporter: [['list']],
  use: { baseURL: `http://localhost:${port}`, trace: 'off', video: 'off' },
  projects: [
    { name: 'computer-en', use: { ...devices['Desktop Chrome'], locale: 'en-GB' }, metadata: { lang: 'en' } },
    { name: 'phone-he', use: { ...devices['Pixel 5'], locale: 'he-IL' }, metadata: { lang: 'he' } },
  ],
  webServer: {
    command: `pnpm exec wrangler pages dev public --port ${port} --compatibility-date 2026-07-21`,
    cwd: '../marketing',
    url: `http://localhost:${port}/skins`,
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
