// @vitest-environment jsdom
/**
 * Bug 27 Dec 2026: on a network that blocks Cloudflare's security check (an internet
 * filter), Sign In stayed grey for ever with no word of why, and the owner was locked out.
 * Now the page says so and still gets the person in: codes and links go by our server
 * (client-sign-in "send_code"), and the password tab offers an emailed code.
 * Run: pnpm -C apps/web test turnstile-blocked-sign-in
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

const h = vi.hoisted(() => ({
  signInWithOtp: vi.fn(async () => ({ error: null })),
  invoke: vi.fn(async () => ({ data: { ok: true }, error: null })),
}));
vi.mock('@/lib/supabase', () => ({
  supabase: {
    auth: { signInWithPassword: vi.fn(), signInWithOtp: h.signInWithOtp, signOut: vi.fn() },
    functions: { invoke: h.invoke },
  },
}));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'en' } }),
}));
vi.mock('@/lib/tenantMembership', () => ({ verifySessionBelongsToTenant: async () => 'ok' }));
vi.mock('@/hooks/useTenant', () => ({ useTenant: () => ({ id: 't-1' }) }));
// Stand-in for Cloudflare's widget on a blocked network: it reports that it can't load.
vi.mock('@/components/captcha/TurnstileWidget', () => ({
  TurnstileWidget: ({ onUnavailable }: { onUnavailable?: () => void }) => (
    <button type="button" onClick={() => onUnavailable?.()}>
      check blocked
    </button>
  ),
}));

import { useLogin } from '@/hooks/useLogin';
import { LoginForm } from '@/components/shared/LoginForm';

function setHostname(hostname: string) {
  Object.defineProperty(window, 'location', {
    configurable: true,
    value: { ...window.location, hostname, origin: `https://${hostname}` },
  });
}

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient()}>
    <MemoryRouter>{children}</MemoryRouter>
  </QueryClientProvider>
);

function blockCheck(widget: ReactNode) {
  const { unmount } = render(<>{widget}</>);
  fireEvent.click(screen.getByRole('button', { name: 'check blocked' }));
  unmount();
}

beforeEach(() => {
  vi.stubEnv('VITE_APP_ROOT_DOMAIN', 'opalswift.com');
  vi.stubEnv('VITE_TURNSTILE_SITE_KEY', 'site-key-1');
  setHostname('hq.opalswift.com');
  localStorage.clear();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe('security check blocked by the network', () => {
  it('marks the check unavailable', () => {
    const { result } = renderHook(() => useLogin(), { wrapper });
    expect(result.current.captcha.unavailable).toBe(false);
    blockCheck(result.current.captcha.widget);
    expect(result.current.captcha.unavailable).toBe(true);
  });

  it('an email code goes by our server, never straight to Supabase without a token', async () => {
    const { result } = renderHook(() => useLogin(), { wrapper });
    blockCheck(result.current.captcha.widget);
    await act(() => result.current.sendEmailCode('owner@b.test'));
    expect(h.signInWithOtp).not.toHaveBeenCalled();
    expect(h.invoke).toHaveBeenCalledWith('client-sign-in', {
      body: expect.objectContaining({ action: 'send_code', email: 'owner@b.test', subdomain: 'hq' }),
    });
    expect(result.current.codeStep).toBe('verify');
  });

  it('a magic link goes by our server too', async () => {
    const { result } = renderHook(() => useLogin(), { wrapper });
    blockCheck(result.current.captcha.widget);
    await act(() => result.current.onSubmit({ email: 'owner@b.test' }, 'magic_link'));
    expect(h.signInWithOtp).not.toHaveBeenCalled();
    expect(h.invoke).toHaveBeenCalledWith('client-sign-in', {
      body: expect.objectContaining({ action: 'send_code', email: 'owner@b.test' }),
    });
  });

  it('the password tab explains and offers an emailed code; no grey dead button', () => {
    const onSubmit = vi.fn();
    render(
      <LoginForm
        isLoading={false}
        message={null}
        codeStep="send"
        codeEmail=""
        onSubmit={onSubmit}
        onVerifyEmailCode={vi.fn()}
        onResendEmailCode={vi.fn()}
        onBackToCodeSend={vi.fn()}
        captcha={{ widget: null, ready: false, unavailable: true }}
      />,
    );
    expect(screen.getByText('pages.login.check_unavailable_password')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'pages.login.sign_in' })).toBeNull();
    fireEvent.change(screen.getByLabelText('form.email'), { target: { value: 'owner@b.test' } });
    const button = screen.getByRole('button', { name: 'pages.login.email_me_code' });
    expect(button).toBeEnabled();
    fireEvent.click(button);
    expect(onSubmit).toHaveBeenCalledWith({ email: 'owner@b.test' }, 'code');
  });

  it('the code tab button works when the check is unavailable', () => {
    render(
      <LoginForm
        isLoading={false}
        message={null}
        codeStep="send"
        codeEmail=""
        initialMode="code"
        onSubmit={vi.fn()}
        onVerifyEmailCode={vi.fn()}
        onResendEmailCode={vi.fn()}
        onBackToCodeSend={vi.fn()}
        captcha={{ widget: null, ready: false, unavailable: true }}
      />,
    );
    expect(screen.getByText('pages.login.check_unavailable_email')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'pages.login.send_code' })).toBeEnabled();
  });
});
