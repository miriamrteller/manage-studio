// @vitest-environment jsdom
/**
 * Bug 24 Dec 2026: a parent whose login belongs to one studio opened an emailed sign-in link
 * on another studio's address. The link signed her in, the app then saw a login from another
 * studio and showed the sign-in page, again and again. Now the emailed link follows the same
 * rule as a password or code sign-in: it opens the person's own studio, signed in. Only when
 * that studio can't be found does it say so, politely, instead of looping.
 * Run: pnpm -C apps/web test sign-in-link-wrong-studio-no-loop
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

const h = vi.hoisted(() => ({
  outcome: 'here' as 'here' | 'opening_own_studio' | 'unknown_studio',
  opened: [] as string[],
}));

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'en' } }) }));
vi.mock('@/hooks/useTenant', () => ({ useTenant: () => ({ id: 't-hq', name: 'Studio B' }) }));
vi.mock('@/hooks/useAuth', () => ({ useAuthSession: () => ({ session: { user: { id: 'u1' } }, isLoading: false }) }));
vi.mock('@/hooks/useCurrentUser', () => ({
  useCurrentUser: () => ({
    user: { id: 'u1', role: ['account_holder'], tenant_id: 't-other' },
    isLoading: false,
    isProfileChecked: true,
  }),
}));
vi.mock('@/lib/authCallback', () => ({
  captureAuthCallbackUrl: () => ({ search: '', hash: '' }),
  clearAuthCallbackUrl: () => undefined,
  establishSessionFromAuthCallback: async () => ({ ok: true }),
}));
vi.mock('@/lib/query-client', () => ({ default: { invalidateQueries: async () => undefined } }));
vi.mock('@/features/enrolment/linkAuthUser', () => ({
  linkGuardianForEngagement: vi.fn(),
  linkMyGuardianAccounts: vi.fn(async () => 0),
}));
vi.mock('@/features/self-serve/selfServeSignup', () => ({
  openStudioSignedIn: vi.fn(async (sub: string) => {
    h.opened.push(sub);
  }),
}));
vi.mock('@/lib/ownStudio', () => ({
  goToOwnStudioIfElsewhere: vi.fn(async (open: (s: string) => Promise<void>) => {
    if (h.outcome === 'opening_own_studio') await open('studio-a');
    return h.outcome;
  }),
}));

import AuthCallbackPage from '@/pages/AuthCallbackPage';

function renderPage() {
  return render(
    <MemoryRouter initialEntries={['/auth/callback']}>
      <Routes>
        <Route path="/auth/callback" element={<AuthCallbackPage />} />
        <Route path="/dashboard" element={<div>dashboard page</div>} />
        <Route path="/login" element={<div>login page</div>} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  cleanup();
  h.outcome = 'here';
  h.opened = [];
  sessionStorage.clear();
});

describe('an emailed sign-in link never loops back to the sign-in page', () => {
  it("a login from another studio opens that studio, signed in, and stays off this studio's pages", async () => {
    h.outcome = 'opening_own_studio';
    renderPage();
    await waitFor(() => expect(h.opened).toEqual(['studio-a']));
    expect(screen.getByText('pages.login.opening_own_studio')).toBeTruthy();
    expect(screen.queryByText('dashboard page')).toBeNull();
    expect(screen.queryByText('login page')).toBeNull();
  });

  it('when that studio cannot be found it says so instead of looping', async () => {
    h.outcome = 'unknown_studio';
    renderPage();
    await waitFor(() => expect(screen.getByText('pages.login.wrong_studio')).toBeTruthy());
    expect(screen.queryByText('dashboard page')).toBeNull();
  });

  it("this studio's own login carries on as before", async () => {
    renderPage();
    await waitFor(() => expect(screen.getByText('dashboard page')).toBeTruthy());
    expect(h.opened).toEqual([]);
  });
});
