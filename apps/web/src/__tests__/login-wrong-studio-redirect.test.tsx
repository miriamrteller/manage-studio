// @vitest-environment jsdom
/**
 * Signing in on another studio's address (e.g. OpalSwift HQ's) takes the person
 * to their own studio, signed in, instead of blocking them. Only when their own
 * studio cannot be found is the old "different studio" message shown.
 * Run: pnpm -C apps/web test login-wrong-studio-redirect.test.tsx
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

const h = vi.hoisted(() => ({
  signInWithPassword: vi.fn(async () => ({ error: null })),
  signOut: vi.fn(async () => ({ error: null })),
  verify: vi.fn(async () => 'wrong_tenant' as 'ok' | 'wrong_tenant' | 'sign_in_off'),
  own: vi.fn(async () => 'photostudio' as string | null),
  openStudioSignedIn: vi.fn(async () => {}),
}));
vi.mock('@/lib/supabase', () => ({
  supabase: { auth: { signInWithPassword: h.signInWithPassword, signOut: h.signOut } },
}));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'en' } }),
}));
vi.mock('@/lib/tenantMembership', () => ({
  verifySessionBelongsToTenant: h.verify,
  ownStudioSubdomain: h.own,
}));
vi.mock('@/features/self-serve/selfServeSignup', () => ({ openStudioSignedIn: h.openStudioSignedIn }));

import { useLogin } from '@/hooks/useLogin';

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient()}>
    <MemoryRouter>{children}</MemoryRouter>
  </QueryClientProvider>
);

async function signIn() {
  const { result } = renderHook(() => useLogin(), { wrapper });
  await act(async () => {
    await result.current.onSubmit({ email: 'owner@photo.test', password: 'devPassword123' }, 'password');
  });
  return result;
}

afterEach(() => {
  vi.clearAllMocks();
  h.verify.mockImplementation(async () => 'wrong_tenant');
  h.own.mockImplementation(async () => 'photostudio');
});

describe('signing in on another studio address', () => {
  it('opens the person’s own studio signed in, without signing out', async () => {
    const result = await signIn();
    expect(h.openStudioSignedIn).toHaveBeenCalledWith('photostudio');
    expect(h.signOut).not.toHaveBeenCalled();
    expect(result.current.message).toEqual({ type: 'success', text: 'pages.login.opening_own_studio' });
  });

  it('falls back to the "different studio" message when their studio is unknown', async () => {
    h.own.mockImplementation(async () => null);
    const result = await signIn();
    expect(h.openStudioSignedIn).not.toHaveBeenCalled();
    expect(h.signOut).toHaveBeenCalled();
    expect(result.current.message).toEqual({ type: 'error', text: 'pages.login.wrong_studio' });
  });

  it('on their own studio nothing changes', async () => {
    h.verify.mockImplementation(async () => 'ok');
    await signIn();
    expect(h.openStudioSignedIn).not.toHaveBeenCalled();
    expect(h.own).not.toHaveBeenCalled();
  });

  it('a client whose sign-in the studio switched off is signed out and told so', async () => {
    h.verify.mockImplementation(async () => 'sign_in_off');
    const result = await signIn();
    expect(h.signOut).toHaveBeenCalledTimes(1);
    expect(h.openStudioSignedIn).not.toHaveBeenCalled();
    expect(result.current.message).toEqual({ type: 'error', text: 'pages.login.sign_in_off' });
  });
});
