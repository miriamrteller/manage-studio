import '@testing-library/jest-dom/vitest';
import { afterEach, vi } from 'vitest';
import { cleanup, configure } from '@testing-library/react';
import i18next from 'i18next';
import { initReactI18next } from 'react-i18next';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { localStore, sessionStore } from '@/lib/browserStorage';
import { BASE_NAMESPACE } from '@/i18n/verticalNamespace';
import { releaseDay } from '@/features/whats-new/releaseDay';

/**
 * findBy and waitFor wait up to 5 s instead of the library's 1 s. On a busy CI runner a page
 * can take just over 1 s to render, which failed tests that pass every time locally
 * (prefill-enrolment "row 18", 23 Dec 2026, 1,025 ms). A test that passes is not slowed.
 */
configure({ asyncUtilTimeout: 5000 });

/**
 * Every feature in packages/shared/src/releases.ts counts as arrived, whatever the real date is,
 * so tests cover the screens studios have now and none changes on the 1st of a month (1 Jan 2027:
 * 13 test files failed overnight with no code change). A test of the screen before a feature
 * arrives sets an earlier day: `vi.mocked(releaseDay).mockReturnValue('2026-12-01')`.
 */
const EVERY_FEATURE_ARRIVED = '9999-12-31';
vi.mock('@/features/whats-new/releaseDay', () => ({ releaseDay: vi.fn(() => '9999-12-31') }));
// A day one test set is not the next one's.
afterEach(() => {
  if (vi.isMockFunction(releaseDay)) releaseDay.mockReturnValue(EVERY_FEATURE_ARRIVED);
});

/**
 * TEST_TODAY=YYYY-MM-DD runs every test as if it were that day (the full regression runs them on
 * the 1st of next month too, so a test that would fail then fails a month early). Only what reads
 * "now" moves: time still passes, and `new Date(value)` is untouched.
 */
if (process.env.TEST_TODAY) {
  const RealDate = Date;
  const shift = Date.parse(`${process.env.TEST_TODAY}T10:00:00Z`) - RealDate.now();
  globalThis.Date = new Proxy(RealDate, {
    construct: (target, args, newTarget) =>
      Reflect.construct(target, args.length === 0 ? [RealDate.now() + shift] : args, newTarget),
    apply: () => new RealDate(RealDate.now() + shift).toString(),
    get: (target, key) => (key === 'now' ? () => RealDate.now() + shift : Reflect.get(target, key)),
  });
}

/**
 * Edge-function modules read `Deno.env` at import time. Vitest runs in Node —
 * provide a minimal Deno shim so payment/calendar imports don't throw.
 */
if (typeof globalThis.Deno === 'undefined') {
  globalThis.Deno = {
    env: {
      get(key: string): string | undefined {
        return process.env[key];
      },
    },
  } as typeof globalThis.Deno;
}

/**
 * Tenants without a verified branded domain send as <subdomain>@this.
 * resolveTenantSender() throws when it is unset — deliberately, so a missing
 * config can never become a guessed sender domain. Tests need it configured.
 */
process.env.PLATFORM_EMAIL_DOMAIN ??= 'opalswift.test';

/** Shared jsdom across files (e.g. --threads false) must not leak rendered trees. */
afterEach(() => {
  cleanup();
  // Forms keep unsaved typing on the device (useKeptTyping): one test's is not the next one's.
  for (const store of [localStore, sessionStore]) {
    for (const key of store.keys()) if (key.startsWith('draft:')) store.removeItem(key);
  }
});

/**
 * Every test file starts with react-i18next's shared instance initialised, in English.
 * i18next and react-i18next live in node_modules, which Vitest does not reload between files, so
 * without this a file that renders translated components only passed when an earlier file had
 * initialised i18n (alone it rendered bare keys).
 *
 * Kept cheap: the instance is set up once per run (the English base file is read and parsed
 * once, synchronously) and later files only reset the language. A test that needs Hebrew or a
 * skin overlay imports '@/i18n/i18n' (the app's full setup) and sets the language itself.
 */
if (!i18next.isInitialized) {
  const en = JSON.parse(readFileSync(resolve(__dirname, '../i18n/en.json'), 'utf8'));
  i18next.use(initReactI18next).init({
    lng: 'en',
    fallbackLng: 'en',
    resources: { en: { [BASE_NAMESPACE]: en } },
    ns: [BASE_NAMESPACE],
    defaultNS: BASE_NAMESPACE,
    interpolation: { escapeValue: false },
    initAsync: false,
  });
}
await i18next.changeLanguage('en');
