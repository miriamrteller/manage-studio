/**
 * Separate logins per studio (owner, 26 Dec 2026) are built behind a switch that is on for
 * the dev website only. Since 28 Dec 2026 live new owners sign up under the sign-up key
 * (SEPARATE_STUDIO_SIGNUP_LIVE), and only studios made that way answer with a key. At every
 * other studio each sign-in uses exactly the email it used before: this test pins that.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ devSite: false, signupLive: true, invoke: vi.fn() }));
vi.mock('@shared/studioLogin', async (importOriginal) => {
  const real = await importOriginal<typeof import('@shared/studioLogin')>();
  return {
    ...real,
    get SEPARATE_STUDIO_SIGNUP_LIVE() {
      return h.signupLive;
    },
  };
});
vi.mock('@/lib/devStudioPicker', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/devStudioPicker')>()),
  isDevSite: () => h.devSite,
}));
vi.mock('@/lib/supabase', () => ({ supabase: { functions: { invoke: h.invoke } } }));

import { signupAuthEmail, studioSignInEmail } from '@/lib/studioAuthEmail';
import { signupLoginKey } from '@shared/studioLogin';

const KEY = 's-0123456789abcdef0123456789abcdef0123456789abcdef@login.opalswift.com';

describe('separate studio logins on live: sign-up switch on and off', () => {
  beforeEach(() => {
    h.devSite = false;
    h.signupLive = true;
    h.invoke.mockReset();
    h.invoke.mockResolvedValue({ data: { ok: true, authEmail: KEY }, error: null });
  });

  it('code and link at a studio without separate logins: the booked-client call as before, and the email as typed', async () => {
    h.invoke.mockResolvedValue({ data: { ok: true }, error: null });
    expect(await studioSignInEmail('ballet', 'Someone@Example.com', { makeBookedClientLogin: true })).toBe('Someone@Example.com');
    expect(h.invoke).toHaveBeenCalledWith('client-sign-in', {
      body: { action: 'prepare', subdomain: 'ballet', email: 'Someone@Example.com' },
    });
  });

  it('password and forgot password at a studio without separate logins: the email as typed, and no login made', async () => {
    h.invoke.mockResolvedValue({ data: { ok: true }, error: null });
    expect(await studioSignInEmail('ballet', 'someone@example.com')).toBe('someone@example.com');
    expect(h.invoke).toHaveBeenCalledWith('client-sign-in', {
      body: { action: 'prepare', subdomain: 'ballet', email: 'someone@example.com', make_login: false },
    });
  });

  it('a studio made with separate logins: its key, for every way', async () => {
    expect(await studioSignInEmail('newstudio', 'someone@example.com')).toBe(KEY);
    expect(await studioSignInEmail('newstudio', 'someone@example.com', { makeBookedClientLogin: true })).toBe(KEY);
  });

  it('no answer from the server: the email as typed', async () => {
    h.invoke.mockRejectedValue(new Error('offline'));
    expect(await studioSignInEmail('ballet', 'Someone@Example.com')).toBe('Someone@Example.com');
  });

  it('app address (no studio): the email as typed, and only the own-studio ask (same answer for everyone)', async () => {
    h.invoke.mockResolvedValue({ data: { ok: true }, error: null });
    expect(await studioSignInEmail(null, 'Someone@Example.com')).toBe('Someone@Example.com');
    expect(h.invoke).toHaveBeenCalledTimes(1);
    expect(h.invoke).toHaveBeenCalledWith('client-sign-in', {
      body: { action: 'own_studio_link', email: 'someone@example.com', redirect_to: expect.stringContaining('/auth/callback') },
    });
  });

  it('app address, password: no ask before the password is tried', async () => {
    expect(await studioSignInEmail(null, 'someone@example.com', { askOwnStudio: false })).toBe('someone@example.com');
    expect(h.invoke).not.toHaveBeenCalled();
  });

  it('sign-up: the sign-up key', async () => {
    expect(await signupAuthEmail(' Someone@Example.com')).toBe(await signupLoginKey('someone@example.com'));
  });

  it('dev site: the server picks this studio login, and sign-up uses the sign-up key', async () => {
    h.devSite = true;
    expect(await studioSignInEmail('ballet', 'someone@example.com')).toBe(KEY);
    expect(h.invoke).toHaveBeenCalledWith('client-sign-in', {
      body: { action: 'prepare', subdomain: 'ballet', email: 'someone@example.com' },
    });
    expect(await signupAuthEmail('someone@example.com')).toBe(await signupLoginKey('someone@example.com'));
  });

  it('sign-up switch off on live: every way exactly as before separate logins', async () => {
    h.signupLive = false;
    expect(await studioSignInEmail('ballet', 'Someone@Example.com', { makeBookedClientLogin: true })).toBe('Someone@Example.com');
    expect(h.invoke).toHaveBeenCalledWith('client-sign-in', {
      body: { action: 'prepare', subdomain: 'ballet', email: 'Someone@Example.com' },
    });
    h.invoke.mockClear();
    expect(await studioSignInEmail('ballet', 'someone@example.com')).toBe('someone@example.com');
    expect(await studioSignInEmail(null, 'someone@example.com')).toBe('someone@example.com');
    expect(h.invoke).not.toHaveBeenCalled();
    expect(await signupAuthEmail(' Someone@Example.com')).toBe('someone@example.com');
  });
});
