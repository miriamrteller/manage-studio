/**
 * Terms §11: at least 30 days' notice of a material change (coordinator, 26 Dec 2026). A studio
 * that existed before an important change is told, and asked to accept it only from the
 * change's `existingStudiosFrom` day; a studio created from the change's date accepts it at once.
 */
import { describe, it, expect } from 'vitest';
import { platformTermsFor, PLATFORM_TERMS_IMPORTANT_CHANGES,
  EXISTING_STUDIOS_NOT_YET, type PlatformTermsImportantChange } from '@shared/legal/platform-terms-changes';

const CHANGES: PlatformTermsImportantChange[] = [
  { id: 'start', date: '2026-12-26', what: 'start', alsoCounts: ['old-hash'] },
  { id: 'paid', date: '2027-01-01', what: 'paid', existingStudiosFrom: '2027-01-31' },
];

describe("terms §11: 30 days' notice for studios that already exist", () => {
  it('an existing studio keeps its accepted version and sees the notice until the day', () => {
    const r = platformTermsFor('2026-11-01', '2027-01-05', CHANGES);
    expect(r.version).toBe('start');
    expect(r.versionsThatCount).toEqual(['start', 'old-hash', 'paid']);
    expect(r.notice).toEqual({ from: '2027-01-31' });
  });

  it('from that day it is asked to accept the new terms, and the notice goes', () => {
    const r = platformTermsFor('2026-11-01', '2027-01-31', CHANGES);
    expect(r).toEqual({ version: 'paid', versionsThatCount: ['paid'], notice: null });
  });

  it('a studio created from the change date accepts the new terms at once, with no notice', () => {
    expect(platformTermsFor('2027-01-01', '2027-01-02', CHANGES)).toEqual({ version: 'paid', versionsThatCount: ['paid'], notice: null });
  });

  it("a studio whose start date can't be read is treated as existing (the promise is kept)", () => {
    expect(platformTermsFor(null, '2027-01-05', CHANGES).version).toBe('start');
  });

  it('a change without the field asks everyone at once, as before', () => {
    const plain = [CHANGES[0], { id: 'b', date: '2027-01-01', what: 'b' }];
    expect(platformTermsFor('2026-11-01', '2027-01-02', plain)).toEqual({ version: 'b', versionsThatCount: ['b'], notice: null });
  });

  it('while the notice has not started, existing studios keep their version and see no notice', () => {
    const notYet = [CHANGES[0], { id: 'paid', date: '2027-01-01', what: 'paid', existingStudiosFrom: EXISTING_STUDIOS_NOT_YET }];
    expect(platformTermsFor('2026-11-01', '2027-06-01', notYet).version).toBe(CHANGES[0].id);
    expect(platformTermsFor('2026-11-01', '2027-06-01', notYet).notice).toBeNull();
    expect(platformTermsFor('2027-01-02', '2027-01-02', notYet).version).toBe('paid');
  });

  it('every real entry with the field gives at least 30 days after its date', () => {
    for (const c of PLATFORM_TERMS_IMPORTANT_CHANGES) {
      if (!c.existingStudiosFrom) continue;
      const days = (Date.parse(c.existingStudiosFrom) - Date.parse(c.date)) / 86_400_000;
      expect(days, c.id).toBeGreaterThanOrEqual(30);
    }
  });
});
