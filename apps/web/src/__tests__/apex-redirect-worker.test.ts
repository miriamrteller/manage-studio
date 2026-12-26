/**
 * Bug 26 Dec 2026: www.opalswift.com showed an empty "Welcome to our studio" page instead of
 * the website, because the app Worker's `*.opalswift.com/*` route also catches `www` and the
 * other reserved names. Those now redirect to the website at the apex.
 */
import { describe, expect, it } from 'vitest';
import { apexRedirectUrl } from '../../worker/apexRedirect';
import { RESERVED_SUBDOMAINS } from '../lib/reservedSubdomains';

const ROOT = 'opalswift.com';

describe('www.opalswift.com goes to the website (bug 26 Dec 2026)', () => {
  it('www keeps the path and query', () => {
    expect(apexRedirectUrl('https://www.opalswift.com/', ROOT)).toBe('https://opalswift.com/');
    expect(apexRedirectUrl('https://www.opalswift.com/blog/x?utm=1', ROOT)).toBe('https://opalswift.com/blog/x?utm=1');
    expect(apexRedirectUrl('https://WWW.opalswift.com./faq', ROOT)).toBe('https://opalswift.com/faq');
  });

  it('every reserved name except app goes to the website', () => {
    for (const name of RESERVED_SUBDOMAINS) {
      const got = apexRedirectUrl(`https://${name}.opalswift.com/`, ROOT);
      expect(got, name).toBe(name === 'app' ? null : 'https://opalswift.com/');
    }
  });

  it('studios, the app, custom domains and the apex are served as before', () => {
    expect(apexRedirectUrl('https://app.opalswift.com/signup', ROOT)).toBeNull();
    expect(apexRedirectUrl('https://creativeballet.opalswift.com/', ROOT)).toBeNull();
    expect(apexRedirectUrl('https://www.creativeballet.opalswift.com/', ROOT)).toBeNull();
    expect(apexRedirectUrl('https://app.creativeballetacademy.com/', ROOT)).toBeNull();
    expect(apexRedirectUrl('https://opalswift.com/', ROOT)).toBeNull();
    expect(apexRedirectUrl('https://www.opalswift.com/', undefined)).toBeNull();
  });
});
