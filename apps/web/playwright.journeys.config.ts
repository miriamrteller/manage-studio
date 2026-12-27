import { defineConfig, devices } from '@playwright/test';

/**
 * Client journey walk: opens the real live and dev websites as a client would,
 * on a phone, in English and Hebrew. No local server. Run by
 * .github/workflows/client-journeys.yml (see the spec for what it may touch).
 *
 *   JOURNEY_LIVE_STUDIOS=hq DEV_HOST=… pnpm -C apps/web exec playwright test -c playwright.journeys.config.ts
 */
export default defineConfig({
  testDir: './e2e/journeys',
  fullyParallel: true,
  workers: 4,
  retries: 0,
  timeout: 240_000,
  reporter: [['list']],
  use: {
    trace: 'off',
    screenshot: 'off',
    video: 'off',
    actionTimeout: 15_000,
    navigationTimeout: 45_000,
  },
  projects: [
    { name: 'phone-en', use: { ...devices['Pixel 5'], locale: 'en-GB' }, metadata: { lang: 'en' } },
    { name: 'phone-he', use: { ...devices['Pixel 5'], locale: 'he-IL' }, metadata: { lang: 'he' } },
  ],
});
