// @vitest-environment jsdom
/**
 * Sign-up links with ?from=<tag> (WhatsApp Status, a friend's share, a marketing page):
 * the tag is kept through the email confirmation and sent when the studio is created.
 * Run: pnpm -C apps/web test signup-from-tag.test.ts
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { normaliseSignupFrom } from '@shared/selfServeSignup';
import { clearSignupFrom, rememberSignupFrom, signupFromTag } from '@/features/self-serve/signupFrom';
import { platformSignupUrl } from '@/lib/platformSignup';

vi.mock('@shared/platformPlan', async (orig) => ({
  ...(await orig<typeof import('@shared/platformPlan')>()),
  SELF_SERVE_SIGNUP_OPEN: true,
}));

beforeEach(() => {
  localStorage.clear();
  vi.stubEnv('VITE_ENABLE_SELF_SERVE_SIGNUP', 'true');
});

describe('sign-up ?from= tag', () => {
  it('keeps a short slug and drops anything else', () => {
    expect(normaliseSignupFrom('status')).toBe('status');
    expect(normaliseSignupFrom('Swap')).toBe('swap');
    expect(normaliseSignupFrom('photographer')).toBe('photographer');
    expect(normaliseSignupFrom('<script>')).toBeNull();
    expect(normaliseSignupFrom('too long '.repeat(10))).toBeNull();
    expect(normaliseSignupFrom('')).toBeNull();
    expect(normaliseSignupFrom(null)).toBeNull();
  });

  it('survives the email link, which drops the query', () => {
    rememberSignupFrom('?from=status');
    expect(signupFromTag('')).toBe('status');
    expect(signupFromTag('?from=swap')).toBe('swap');
    clearSignupFrom();
    expect(signupFromTag('')).toBeNull();
  });

  it('a bad tag is not remembered, and a plain sign-up stays untagged', () => {
    rememberSignupFrom('?from=<script>');
    expect(signupFromTag('')).toBeNull();
    rememberSignupFrom('');
    expect(signupFromTag('')).toBeNull();
  });

  it('/signup keeps both a field page and the shared link that brought the visitor', () => {
    const url = platformSignupUrl('?from=status&field=photographer&start=1');
    expect(new URLSearchParams(url.split('?')[1]).get('field')).toBe('photographer');
    rememberSignupFrom(url.slice(url.indexOf('?')));
    expect(signupFromTag('')).toBe('status');
  });

  it('/signup keeps status and swap, and still opens create-studio with no tag', () => {
    expect(platformSignupUrl('?from=status')).toBe('/create-studio?from=status');
    expect(platformSignupUrl('?from=swap')).toBe('/create-studio?from=swap');
    expect(platformSignupUrl('')).toBe('/create-studio');
    expect(platformSignupUrl('?from=<script>')).toBe('/create-studio');
  });
});
