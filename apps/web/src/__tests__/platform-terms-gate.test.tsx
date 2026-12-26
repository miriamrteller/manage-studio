// @vitest-environment jsdom
/**
 * The "Before you continue" box (OpalSwift terms, DPA, privacy) for studio
 * admins: shown on the live site until accepted, never on the dev website
 * (owner, 22 Dec 2026: dev studios are test studios).
 * Run: pnpm -C apps/web test platform-terms-gate.test.tsx
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const h = vi.hoisted(() => ({ accepted: false, hasAccepted: vi.fn() }));
vi.mock('@/hooks/useCurrentUser', () => ({ useCurrentUser: () => ({ user: { id: 'a', role: ['tenant_admin'] }, isLoading: false }) }));
vi.mock('@/hooks/useTenant', () => {
  const tenant = { id: 't-1', name: 'Test Studio', subdomain: 'teststudio' };
  return { useTenant: () => tenant };
});
vi.mock('@/legal/acceptance', () => ({
  platformTermsVersion: () => Promise.resolve('v1'),
  currentPlatformTermsAcceptance: (...a: unknown[]) => {
    h.hasAccepted(...a);
    return Promise.resolve({ version: 'v1', accepted: h.accepted });
  },
  recordLegalAcceptance: () => Promise.resolve(),
}));

import i18n from '@/i18n/i18n';
import { PlatformTermsGate } from '@/components/legal/PlatformTermsGate';

function renderGate(devSite: boolean) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <I18nextProvider i18n={i18n}>
        <MemoryRouter>
          <PlatformTermsGate devSite={devSite}><p>studio admin</p></PlatformTermsGate>
        </MemoryRouter>
      </I18nextProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  h.accepted = false;
  h.hasAccepted.mockReset();
});

describe('PlatformTermsGate', () => {
  it('live site: shows the box until the terms are accepted', async () => {
    renderGate(false);
    expect(await screen.findByRole('heading', { name: i18n.t('legal.platform_gate.title') })).toBeTruthy();
    expect(screen.queryByText('studio admin')).toBeNull();
  });

  it('live site: no box once accepted', async () => {
    h.accepted = true;
    renderGate(false);
    expect(await screen.findByText('studio admin')).toBeTruthy();
    expect(screen.queryByRole('heading', { name: i18n.t('legal.platform_gate.title') })).toBeNull();
  });

  it('dev website: never shows the box and never checks', async () => {
    renderGate(true);
    expect(screen.getByText('studio admin')).toBeTruthy();
    await waitFor(() => expect(h.hasAccepted).not.toHaveBeenCalled());
    expect(screen.queryByRole('heading', { name: i18n.t('legal.platform_gate.title') })).toBeNull();
  });
});
