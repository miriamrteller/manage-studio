/**
 * Separate logins per studio (owner, 26 Dec 2026) are built behind a switch that is on for
 * the dev website only. With it off (live), every sign-in and sign-up must use exactly the
 * email and the server call it used before: this test pins that.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ devSite: false, invoke: vi.fn() }));
vi.mock('@/lib/devStudioPicker', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/devStudioPicker')>()),
  isDevSite: () => h.devSite,
}));
vi.mock('@/lib/supabase', () => ({ supabase: { functions: { invoke: h.invoke } } }));

import { signupAuthEmail, studioSignInEmail } from '@/lib/studioAuthEmail';
import { signupLoginKey } from '@shared/studioLogin';

const KEY = 's-0123456789abcdef0123456789abcdef0123456789abcdef@login.opalswift.com';

describe('separate studio logins: live is unchanged while the switch is off', () => {
  beforeEach(() => {
    h.devSite = false;
    h.invoke.mockReset();
    h.invoke.mockResolvedValue({ data: { ok: true, authEmail: KEY }, error: null });
  });

  it('code and link: the booked-client call as before, and the email as typed', async () => {
    expect(await studioSignInEmail('ballet', 'Someone@Example.com', { makeBookedClientLogin: true })).toBe('Someone@Example.com');
    expect(h.invoke).toHaveBeenCalledWith('client-sign-in', {
      body: { action: 'prepare', subdomain: 'ballet', email: 'Someone@Example.com' },
    });
  });

  it('password and forgot password: no server call, the email as typed', async () => {
    expect(await studioSignInEmail('ballet', 'someone@example.com')).toBe('someone@example.com');
    expect(h.invoke).not.toHaveBeenCalled();
  });

  it('sign-up: the plain email', async () => {
    expect(await signupAuthEmail(' Someone@Example.com')).toBe('someone@example.com');
  });

  it('dev site: the server picks this studio login, and sign-up uses the sign-up key', async () => {
    h.devSite = true;
    expect(await studioSignInEmail('ballet', 'someone@example.com')).toBe(KEY);
    expect(h.invoke).toHaveBeenCalledWith('client-sign-in', {
      body: { action: 'prepare', subdomain: 'ballet', email: 'someone@example.com', separate_logins: true },
    });
    expect(await signupAuthEmail('someone@example.com')).toBe(await signupLoginKey('someone@example.com'));
  });
});
