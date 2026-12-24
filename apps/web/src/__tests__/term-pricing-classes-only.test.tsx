// @vitest-environment jsdom
/**
 * Bug (24 Dec 2026, easy-to-find audit): "Paying by the term", a classes setting, showed on the
 * payment settings of studios that don't teach classes (e.g. a photographer). It shows only
 * when the studio teaches classes.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { I18nextProvider } from 'react-i18next';
import { EXISTING_STUDIO_PROFILE } from '@shared/index';

const h = vi.hoisted(() => ({ tenant: {} as Record<string, unknown> }));
vi.mock('@/hooks/useAuth', () => ({ useAuthSession: () => ({ session: { user: { id: 'user-1' } }, isLoading: false }) }));
vi.mock('@/lib/supabase', () => ({ supabase: { rpc: vi.fn(), from: vi.fn(), functions: { invoke: vi.fn() } } }));
vi.mock('@/hooks/useTenant', () => ({ useTenant: () => h.tenant }));
vi.mock('@/features/settings/components/TermPricingSetting', () => ({
  TermPricingSetting: () => <p>term-pricing-setting</p>,
}));

import i18n from '@/i18n/i18n';
import { PaymentSettingsForm } from '@/features/settings/components/PaymentSettingsForm';

function renderFor(teachesClasses: boolean) {
  h.tenant = {
    id: 't1',
    payment_provider: 'offline',
    invoicing_provider: 'none',
    profile: { ...EXISTING_STUDIO_PROFILE, teachesClasses },
  };
  render(
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>
          <PaymentSettingsForm />
        </MemoryRouter>
      </QueryClientProvider>
    </I18nextProvider>,
  );
}

afterEach(cleanup);

describe('Paying by the term shows only for class studios', () => {
  it('a studio without classes does not see it', () => {
    renderFor(false);
    expect(screen.queryByText('term-pricing-setting')).toBeNull();
  });

  it('a studio that teaches classes sees it', () => {
    renderFor(true);
    expect(screen.getByText('term-pricing-setting')).toBeInTheDocument();
  });
});
