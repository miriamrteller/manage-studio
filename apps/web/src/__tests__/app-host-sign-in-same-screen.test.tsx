// @vitest-environment jsdom
/**
 * app.opalswift.com sign-in (owner's yes, 26 Dec 2026): the door for studio owners. Every
 * email gets the same "check your email" words, so the page never shows whether an email
 * has a login, or where. An email with no login gets that same screen (nothing is sent).
 * A studio's client is told to type their email anyway: the email opens their own studio
 * (send-auth-email/app-host-own-studio.test.ts). Studio addresses are unchanged.
 * Run: pnpm -C apps/web test app-host-sign-in-same-screen.test.tsx
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

const h = vi.hoisted(() => ({ signInWithOtp: vi.fn() }));
vi.mock('@/lib/supabase', () => ({
  supabase: { auth: { signInWithOtp: h.signInWithOtp, signInWithPassword: vi.fn(), verifyOtp: vi.fn(), signOut: vi.fn() } },
}));
vi.mock('@/lib/tenantMembership', () => ({ verifySessionBelongsToTenant: async () => 'ok' }));
vi.mock('@/hooks/useTenant', () => ({
  useTenant: () => null,
  useTenantQuery: () => ({ tenant: null, isLoading: false, notFound: false }),
}));
vi.mock('@/hooks/useAuth', () => ({ useAuthSession: () => ({ session: null, isLoading: false }) }));
vi.mock('@/hooks/useCurrentUser', () => ({ useCurrentUser: () => ({ user: null, isLoading: false, isProfileChecked: false }) }));

import i18n from '@/i18n/i18n';
import LoginPage from '@/pages/LoginPage';

const EMAIL = 'someone@example.com';

function setHostname(hostname: string) {
  Object.defineProperty(window, 'location', {
    configurable: true,
    value: { ...window.location, hostname, origin: `https://${hostname}` },
  });
}

function renderLogin() {
  return render(
    <I18nextProvider i18n={i18n}>
      <MemoryRouter initialEntries={['/login?mode=code']}>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
        </Routes>
      </MemoryRouter>
    </I18nextProvider>,
  );
}

async function sendCode() {
  fireEvent.change(screen.getByLabelText('Email'), { target: { value: EMAIL } });
  fireEvent.click(screen.getByRole('button', { name: 'Send Code' }));
}

const SAME_WORDS = `If ${EMAIL} has a login with OpalSwift, we've sent you what you need to sign in.`;

beforeEach(() => {
  vi.stubEnv('VITE_APP_ROOT_DOMAIN', 'opalswift.com');
  setHostname('app.opalswift.com');
  window.localStorage.clear();
});
afterEach(async () => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
  await i18n.changeLanguage('en');
});

describe('app.opalswift.com: the same screen for every email', () => {
  it('an email with a login: neutral words, never "we sent a code"', async () => {
    h.signInWithOtp.mockResolvedValue({ error: null });
    renderLogin();
    await sendCode();
    expect(await screen.findByText(new RegExp(SAME_WORDS.replace(/[.?]/g, '\\$&')))).toBeInTheDocument();
    expect(screen.queryByText(/We sent a code to/)).not.toBeInTheDocument();
    expect(screen.getByTestId('email-cooldown')).toHaveTextContent('Please check your inbox (and spam).');
  });

  it('an email with no login: the very same screen, no "couldn\'t find an account"', async () => {
    h.signInWithOtp.mockResolvedValue({ error: { message: 'User not found' } });
    renderLogin();
    await sendCode();
    expect(await screen.findByText(new RegExp(SAME_WORDS.replace(/[.?]/g, '\\$&')))).toBeInTheDocument();
    expect(screen.queryByText(/couldn't find an account/i)).not.toBeInTheDocument();
  });

  it('tells a studio\'s client to type their email anyway', () => {
    renderLogin();
    expect(screen.getByTestId('platform-client-hint')).toHaveTextContent(
      "A client of a studio? Type your email anyway and we'll send you a link to your studio.",
    );
  });

  it('in Hebrew', async () => {
    await i18n.changeLanguage('he');
    h.signInWithOtp.mockResolvedValue({ error: null });
    renderLogin();
    expect(screen.getByTestId('platform-client-hint')).toHaveTextContent('לקוחות של סטודיו?');
  });
});

describe('a studio\'s own address is unchanged', () => {
  it('keeps "we sent a code" and no client hint', async () => {
    setHostname('creativeballet.opalswift.com');
    h.signInWithOtp.mockResolvedValue({ error: null });
    renderLogin();
    expect(screen.queryByTestId('platform-client-hint')).not.toBeInTheDocument();
    await sendCode();
    expect(await screen.findByText(`We sent a code to ${EMAIL}.`)).toBeInTheDocument();
  });
});
