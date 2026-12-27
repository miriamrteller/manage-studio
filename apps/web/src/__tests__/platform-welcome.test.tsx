// @vitest-environment jsdom
/**
 * app.opalswift.com shows OpalSwift's welcome / sign-in gate at "/".
 * Run: pnpm -C apps/web test platform-welcome.test.tsx
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const h = vi.hoisted(() => ({
  session: null as unknown,
  user: null as unknown,
  rows: [] as Array<Record<string, string>>,
  eqCalls: [] as unknown[],
  rpc: vi.fn(),
  openStudioSignedIn: vi.fn(async () => {}),
}));

// Sign-up is open in code since the opening (SELF_SERVE_SIGNUP_OPEN); these tests cover the
// settings that still switch it on and off on their own.
vi.mock('@shared/platformPlan', async (orig) => ({ ...(await orig<typeof import('@shared/platformPlan')>()), SELF_SERVE_SIGNUP_OPEN: false }));
vi.mock('@/hooks/useAuth', () => ({ useAuthSession: () => ({ session: h.session, isLoading: false }) }));
vi.mock('@/hooks/useCurrentUser', () => ({ useCurrentUser: () => ({ user: h.user, isLoading: false }) }));
vi.mock('@/hooks/useLanguage', () => ({ useLanguage: () => ({ language: 'en', setLanguage: vi.fn() }) }));
vi.mock('@/components/LegalFooterLinks', () => ({ LegalFooterLinks: () => <nav aria-label="Legal" /> }));
vi.mock('@/lib/supabase', () => {
  const builder = {
    select: () => builder,
    order: () => builder,
    eq: (...args: unknown[]) => { h.eqCalls.push(args); return builder; },
    then: (resolve: (v: unknown) => void) => resolve({ data: h.rows, error: null }),
  };
  return { supabase: { from: () => builder, rpc: h.rpc, auth: { signOut: vi.fn() } } };
});

vi.mock('@/features/self-serve/selfServeSignup', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/self-serve/selfServeSignup')>()),
  openStudioSignedIn: h.openStudioSignedIn,
}));

import i18n from '@/i18n/i18n';
import { StudioHostGate } from '@/layouts/StudioHostGate';

function setHostname(hostname: string) {
  Object.defineProperty(window, 'location', {
    configurable: true,
    value: { ...window.location, hostname },
  });
}

function renderAt(path = '/') {
  return render(
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={[path]}>
          <StudioHostGate>
            <p>studio app</p>
          </StudioHostGate>
        </MemoryRouter>
      </QueryClientProvider>
    </I18nextProvider>,
  );
}

const session = { user: { id: 'u-1' } };
const parent = { id: 'u-1', role: ['parent'], tenant_id: 't-1' };
const studioAdmin = { id: 'u-2', role: ['tenant_admin'], tenant_id: 't-1' };
const owner = { id: 'u-9', role: ['super_admin'], tenant_id: 't-0' };

beforeEach(() => {
  vi.stubEnv('VITE_APP_ROOT_DOMAIN', 'opalswift.com');
  setHostname('app.opalswift.com');
  h.session = null;
  h.user = null;
  h.rows = [];
  h.eqCalls = [];
  h.openStudioSignedIn.mockClear();
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await i18n.changeLanguage('en');
});

describe('app.opalswift.com welcome', () => {
  it('signed out: OpalSwift welcome with Sign in, no studio wording', () => {
    renderAt();
    expect(screen.getByRole('heading', { name: 'Get paid. Stay compliant. Freelance in Israel.' })).toBeInTheDocument();
    expect(screen.getByText('Sign in to manage your studio.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'About OpalSwift' })).toHaveAttribute('href', 'https://opalswift.com');
    expect(screen.getByRole('navigation', { name: 'Legal' })).toBeInTheDocument();
    const logos = Array.from(document.querySelectorAll('img')).map((img) => img.getAttribute('src') ?? '');
    expect(logos.filter((src) => src.includes('opalswift-gem'))).toHaveLength(2);
    expect(screen.queryByText('studio app')).not.toBeInTheDocument();
    expect(document.body).not.toHaveTextContent(/Ballet|Classes|Studio$/);
  });

  it('signed out, self-serve signup on: "Start your 14-day free trial" next to Sign in', () => {
    vi.stubEnv('VITE_ENABLE_SELF_SERVE_SIGNUP', 'true');
    renderAt();
    expect(screen.getByRole('button', { name: 'Start your 14-day free trial' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeInTheDocument();
  });

  it('signed out, self-serve signup off: no "Start your 14-day free trial"', () => {
    renderAt();
    expect(screen.queryByRole('button', { name: 'Start your 14-day free trial' })).not.toBeInTheDocument();
  });

  it('signed out, Hebrew', async () => {
    await i18n.changeLanguage('he');
    renderAt();
    expect(screen.getByRole('button', { name: 'התחברות' })).toBeInTheDocument();
    expect(screen.getByText('תתרכז במה שאתה עושה הכי טוב. אנחנו נדאג לשאר.')).toBeInTheDocument();
  });

  it('signed in with one studio: links to its address', async () => {
    h.session = session;
    h.user = parent;
    h.rows = [{ id: 't-1', name: 'Creative Ballet Academy', subdomain: 'creativeballet' }];
    renderAt();
    const link = await screen.findByRole('link', { name: /Creative Ballet Academy/ });
    expect(link).toHaveAttribute('href', 'https://creativeballet.opalswift.com');
    expect(screen.getByRole('heading', { name: 'Your studio' })).toBeInTheDocument();
    expect(h.eqCalls).toEqual([['id', 't-1']]);
    expect(screen.queryByRole('link', { name: 'Set up a new studio' })).not.toBeInTheDocument();
  });

  it('studio admin with one studio: goes straight to it, signed in', async () => {
    h.session = session;
    h.user = studioAdmin;
    h.rows = [{ id: 't-1', name: 'Creative Ballet Academy', subdomain: 'creativeballet' }];
    renderAt();
    expect(await screen.findByText('Opening your studio…')).toBeInTheDocument();
    expect(h.openStudioSignedIn).toHaveBeenCalledTimes(1);
    expect(h.openStudioSignedIn).toHaveBeenCalledWith('creativeballet');
    expect(screen.queryByRole('link', { name: /Creative Ballet Academy/ })).not.toBeInTheDocument();
  });

  it('studio admin, Hebrew: the opening note in Hebrew', async () => {
    await i18n.changeLanguage('he');
    h.session = session;
    h.user = studioAdmin;
    h.rows = [{ id: 't-1', name: 'Creative Ballet Academy', subdomain: 'creativeballet' }];
    renderAt();
    expect(await screen.findByText('פותחים את הסטודיו…')).toBeInTheDocument();
  });

  it('teacher with one studio: keeps the link, no automatic opening', async () => {
    h.session = session;
    h.user = { id: 'u-3', role: ['teacher'], tenant_id: 't-1' };
    h.rows = [{ id: 't-1', name: 'Creative Ballet Academy', subdomain: 'creativeballet' }];
    renderAt();
    expect(await screen.findByRole('link', { name: /Creative Ballet Academy/ })).toBeInTheDocument();
    expect(h.openStudioSignedIn).not.toHaveBeenCalled();
  });

  it('studio admin with several studios: picks one from the list', async () => {
    h.session = session;
    h.user = studioAdmin;
    h.rows = [
      { id: 't-1', name: 'Creative Ballet Academy', subdomain: 'creativeballet' },
      { id: 't-2', name: 'Lens Studio', subdomain: 'lens-studio' },
    ];
    renderAt();
    expect(await screen.findByRole('link', { name: /Lens Studio/ })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Creative Ballet Academy/ })).toBeInTheDocument();
    expect(h.openStudioSignedIn).not.toHaveBeenCalled();
  });

  it('platform owner with two studios: the Studios list (source, status, created), plus "Set up a new studio"', async () => {
    h.session = session;
    h.user = owner;
    h.rows = [
      { id: 't-1', name: 'Creative Ballet Academy', subdomain: 'creativeballet', signup_source: 'operator', sub_status: 'trialing', created_at: '2026-10-01T10:00:00Z' },
      { id: 't-2', name: '', subdomain: 'lens-studio', signup_source: 'self_serve', sub_status: 'active', created_at: '2026-11-02T10:00:00Z' },
    ];
    renderAt();
    expect(await screen.findByRole('heading', { name: 'Studios' })).toBeInTheDocument();
    for (const header of ['Studio', 'How it started', 'Status', 'Created']) {
      expect(screen.getByRole('columnheader', { name: header })).toBeInTheDocument();
    }
    const rows = screen.getAllByRole('row');
    expect(rows[1]).toHaveTextContent('Set up by OpalSwift');
    expect(rows[1]).toHaveTextContent('Free beta');
    expect(rows[1]).toHaveTextContent('1 Oct 2026');
    expect(rows[2]).toHaveTextContent('Self-serve');
    expect(rows[2]).toHaveTextContent('Active');
    expect(screen.getByRole('link', { name: /Creative Ballet Academy/ })).toHaveAttribute('href', 'https://creativeballet.opalswift.com');
    expect(screen.getByRole('link', { name: /lens-studio/ })).toHaveAttribute('href', 'https://lens-studio.opalswift.com');
    // The shared primary Button (brand gradient), no longer a bare link.
    expect(screen.getByRole('button', { name: 'Set up a new studio' })).toBeInTheDocument();
    expect(h.eqCalls).toEqual([]);
    expect(h.openStudioSignedIn).not.toHaveBeenCalled();
  });

  it('platform owner on an empty platform (no studio of her own): "Set up a new studio"', async () => {
    h.session = session;
    h.user = { id: 'u-9', role: ['super_admin'], tenant_id: null };
    h.rows = [];
    renderAt();
    expect(await screen.findByRole('button', { name: 'Set up a new studio' })).toBeInTheDocument();
    expect(screen.queryByText("Your account isn't linked to a studio yet. Contact OpalSwift.")).not.toBeInTheDocument();
  });

  it('signed in with no studio, self-serve signup off: contact OpalSwift + sign out', () => {
    vi.stubEnv('VITE_ENABLE_SELF_SERVE_SIGNUP', 'false');
    h.session = session;
    renderAt();
    expect(screen.getByText("Your account isn't linked to a studio yet. Contact OpalSwift.")).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /log ?out|sign out/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Set up my studio' })).not.toBeInTheDocument();
  });

  it('signed in with no studio, self-serve signup on: the setup flow', () => {
    vi.stubEnv('VITE_ENABLE_SELF_SERVE_SIGNUP', 'true');
    h.session = session;
    renderAt();
    expect(screen.getByRole('button', { name: 'Set up my studio' })).toBeInTheDocument();
  });

  it('other paths on the app host are unchanged (login, onboarding, handoff)', () => {
    for (const path of ['/login', '/dashboard', '/platform/onboard', '/auth/session-handoff']) {
      const { unmount } = renderAt(path);
      expect(screen.getByText('studio app')).toBeInTheDocument();
      unmount();
    }
  });

  it('a studio host and plain localhost keep their own home page', () => {
    h.rpc.mockReturnValue(new Promise(() => {}));
    for (const host of ['creativeballet.opalswift.com', 'localhost']) {
      setHostname(host);
      const { unmount } = renderAt();
      expect(screen.getByText('studio app')).toBeInTheDocument();
      unmount();
    }
  });
});
