/**
 * Bug (25 Dec 2026, client journey checks): a guest on the class payment page (opened from
 * the emailed link, not signed in) made a get_person_consents call, which only signed-in users
 * may make, so it was refused with 401 every time. The page still worked, but it asked for
 * something it could never get.
 *
 * Fix: usePersonConsents only asks when there is a session. This test keeps that.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const src = readFileSync(resolve(__dirname, '../legal/consents.ts'), 'utf8');
const grants = readFileSync(resolve(__dirname, '../../../../supabase/migrations/20261101000400_consent_records.sql'), 'utf8');

describe('guest payment page makes no consents call (bug 25 Dec 2026)', () => {
  it('get_person_consents is for signed-in users only', () => {
    expect(grants).toMatch(/GRANT EXECUTE ON FUNCTION get_person_consents\(UUID\) TO authenticated;/);
  });

  it('usePersonConsents waits for a session', () => {
    const hook = src.slice(src.indexOf('export function usePersonConsents'));
    expect(hook).toMatch(/useAuthSession\(\)/);
    expect(hook).toMatch(/enabled:\s*!!personId && !!session/);
  });
});
