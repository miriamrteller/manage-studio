import { defineConfig, devices } from '@playwright/test';

/**
 * Separate logins dev check (e2e/separate-logins): the dev website only, one browser, no
 * screenshots, traces or videos (the Actions logs are public). Run by
 * .github/workflows/separate-logins-dev-check.yml.
 */
export default defineConfig({
  testDir: './e2e/separate-logins',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 8 * 60_000,
  reporter: [['line']],
  use: {
    trace: 'off',
    screenshot: 'off',
    video: 'off',
    actionTimeout: 20_000,
    navigationTimeout: 45_000,
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], locale: 'en-GB' } }],
});
