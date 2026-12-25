// @vitest-environment jsdom
/**
 * Bug (25 Dec 2026, client journey checks): a client browsing in one language opened their
 * emailed gallery link, which signs them in, and the next pages (the order's payment page, the
 * contract) came up in the other language. Two causes, both fixed here:
 *  1. Signed in with no saved language, the screen switched to the studio's default and
 *     dropped the language this browser was already using.
 *  2. The language was decided once per visit, sometimes before the studio had loaded, so it
 *     could lock in English even at a Hebrew studio (which is why it looked random).
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { resolveEffectiveLanguage } from '@/lib/resolve-language';

afterEach(() => localStorage.clear());

const signedIn = { profileLanguage: null, isAuthenticated: true, isProfileChecked: true } as const;

describe('client language stays the same on sign-in (bug 25 Dec 2026)', () => {
  it('signed in with no saved language keeps the language this browser was using', () => {
    localStorage.setItem('language', 'en');
    expect(resolveEffectiveLanguage({ ...signedIn, tenantDefault: 'he' })).toBe('en');
    localStorage.setItem('language', 'he');
    expect(resolveEffectiveLanguage({ ...signedIn, tenantDefault: 'en' })).toBe('he');
  });

  it("a login's saved language still wins", () => {
    localStorage.setItem('language', 'en');
    expect(resolveEffectiveLanguage({ ...signedIn, profileLanguage: 'he', tenantDefault: 'en' })).toBe('he');
  });

  it("nothing chosen yet: the studio's default", () => {
    expect(resolveEffectiveLanguage({ ...signedIn, tenantDefault: 'he' })).toBe('he');
  });

  it('the language is not decided before the studio has loaded', () => {
    const src = readFileSync(resolve(__dirname, '../contexts/LanguageContext.tsx'), 'utf8');
    expect(src).toMatch(/if \(tenantLoading\) return;/);
  });
});
