/**
 * Opening release (26 Dec 2026): public sign-up is switched on in code, so no dashboard step is
 * needed. The web app and the provision-studio function read the same switch.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { SELF_SERVE_SIGNUP_OPEN, TRIAL_LEADS_IN_HQ } from '@shared/platformPlan';
import { isSelfServeSignupEnabled } from '@/features/self-serve/selfServeSignup';

afterEach(() => vi.unstubAllEnvs());

describe('sign-up open in code', () => {
  it('is open without any setting', () => {
    vi.stubEnv('VITE_ENABLE_SELF_SERVE_SIGNUP', 'false');
    expect(SELF_SERVE_SIGNUP_OPEN).toBe(true);
    expect(isSelfServeSignupEnabled()).toBe(true);
  });

  it('the server reads the same switch', () => {
    const src = readFileSync(resolve(__dirname, '../../../../supabase/functions/provision-studio/index.ts'), 'utf8');
    expect(src).toMatch(/enabled: SELF_SERVE_SIGNUP_OPEN \|\|/);
  });

  it('new trial studios show as HQ leads', () => {
    expect(TRIAL_LEADS_IN_HQ).toBe(true);
  });
});
