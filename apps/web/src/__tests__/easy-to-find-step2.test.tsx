// @vitest-environment jsdom
/**
 * Easy-to-find audit, step 2 (owner yes 24 Dec 2026): "How clients can pay you" is the first
 * section of Settings › Online payments, and the "pay at the studio" tick says it is about card.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { I18nextProvider } from 'react-i18next';
import en from '@/i18n/en.json';
import he from '@/i18n/he.json';

const h = vi.hoisted(() => ({ tenant: {} as Record<string, unknown> }));
vi.mock('@/hooks/useAuth', () => ({ useAuthSession: () => ({ session: { user: { id: 'user-1' } }, isLoading: false }) }));
vi.mock('@/lib/supabase', () => ({ supabase: { rpc: vi.fn(), from: vi.fn(), functions: { invoke: vi.fn() } } }));
vi.mock('@/hooks/useTenant', () => ({ useTenant: () => h.tenant }));
vi.mock('@/features/settings/components/PayWaysSetting', () => ({ PayWaysSetting: () => <p>pay-ways</p> }));

import i18n from '@/i18n/i18n';
import { PaymentSettingsForm } from '@/features/settings/components/PaymentSettingsForm';

afterEach(cleanup);

describe('Online payments: how clients can pay you comes first', () => {
  it('shows the pay ways before the card provider choice', () => {
    h.tenant = { id: 't1', payment_provider: 'offline', invoicing_provider: 'none' };
    const { container } = render(
      <I18nextProvider i18n={i18n}>
        <QueryClientProvider client={new QueryClient()}>
          <MemoryRouter>
            <PaymentSettingsForm />
          </MemoryRouter>
        </QueryClientProvider>
      </I18nextProvider>,
    );
    const text = container.textContent ?? '';
    expect(text.indexOf('pay-ways')).toBe(0);
    expect(screen.getByText('pay-ways')).toBeInTheDocument();
  });

  it('the tick says it is about card online, in both languages', () => {
    expect(en.settings.offline_payments.enabled_label).toMatch(/card/i);
    expect(he.settings.offline_payments.enabled_label).toMatch(/כרטיס/);
  });
});
