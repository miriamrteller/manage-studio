/**
 * Bug (26 Dec 2026): studio admins were asked to accept the OpalSwift terms
 * and DPA again after any edit to the files, even a hidden lawyer note
 * (Creative Ballet was asked 5 times in 8 weeks). The version was a hash of
 * the files. Owner decision: ask again only for important changes, which are
 * listed by hand in PLATFORM_TERMS_IMPORTANT_CHANGES.
 * Run: pnpm -C apps/web test terms-asked-again-every-edit
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => ({ accepted: new Set<string>(), calls: [] as string[] }));
vi.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: (_fn: string, args: { p_version: string }) => {
      h.calls.push(args.p_version);
      return Promise.resolve({ data: h.accepted.has(args.p_version), error: null });
    },
  },
}));

import { currentPlatformTermsAcceptance, platformTermsVersion } from '@/legal/acceptance';
import {
  PLATFORM_TERMS_IMPORTANT_CHANGES,
  currentPlatformTermsVersion,
  platformTermsFor,
  platformTermsVersionsThatCount,
} from '@shared/legal/platform-terms-changes';
import { studioDate } from '@shared/studioTime';

beforeEach(() => {
  h.accepted = new Set();
  h.calls = [];
});

describe('terms are accepted again only after an important change', () => {
  it('the version is the latest important change, not a hash of the files', async () => {
    const latest = PLATFORM_TERMS_IMPORTANT_CHANGES[PLATFORM_TERMS_IMPORTANT_CHANGES.length - 1];
    expect(await platformTermsVersion()).toBe(latest.id);
  });

  it('the acceptance check never reads the legal files', () => {
    const src = readFileSync(resolve(__dirname, '../legal/acceptance.ts'), 'utf8');
    expect(src).not.toMatch(/loadLegalTemplate|legalTextVersion/);
  });

  it('accepting the current version counts', async () => {
    h.accepted.add(await platformTermsVersion());
    expect((await currentPlatformTermsAcceptance('t-1')).accepted).toBe(true);
  });

  it("an acceptance of 26 Dec's words recorded the old way still counts, so nobody is asked again", async () => {
    // The switch itself: while the starting point is the latest change, the old hash counts.
    const start = PLATFORM_TERMS_IMPORTANT_CHANGES.slice(0, 1);
    expect(currentPlatformTermsVersion(start)).toBe('terms-2026-12-26');
    expect(platformTermsVersionsThatCount(start)).toContain('0af1c63a-gdi');
    expect(platformTermsFor('2026-11-01', '2026-12-26', start).versionsThatCount).toContain('0af1c63a-gdi');
    h.accepted.add('0af1c63a-gdi');
    const r = await currentPlatformTermsAcceptance('t-1');
    expect(r.accepted).toBe(platformTermsFor(null, studioDate()).versionsThatCount.includes('0af1c63a-gdi'));
  });

  it('an older acceptance does not count', async () => {
    h.accepted.add('7f4fb72c-fqm');
    expect((await currentPlatformTermsAcceptance('t-1')).accepted).toBe(false);
  });

  it('entries keep their ids unique, dated and in order', () => {
    const ids = PLATFORM_TERMS_IMPORTANT_CHANGES.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    const dates = PLATFORM_TERMS_IMPORTANT_CHANGES.map((c) => c.date);
    for (const d of dates) expect(d).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect([...dates].sort()).toEqual(dates);
    // Only the starting point may carry old hash versions.
    for (const c of PLATFORM_TERMS_IMPORTANT_CHANGES.slice(1)) expect(c.alsoCounts ?? []).toEqual([]);
  });
});
