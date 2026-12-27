// @vitest-environment jsdom
/**
 * Bug 24 Dec 2026 (workflow audit): after "Accept and pay deposit", the pay page offered "Sign the
 * contract", but the link only lived in the page's navigation state. Coming back from the card
 * page (?result=success) lost it. Now the link comes with the payment itself, so it is there
 * whenever the page opens. It sits beside Pay and never blocks it.
 * Run: pnpm -C apps/web test contract-link-after-card-return
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { renderInApp, setLanguage, setTenant } from './helpers/verticalHarness';
import { PublicPayRequest } from '@/features/jobs/components/PublicPayRequest';

vi.mock('@/hooks/useTenant', async () => (await import('./helpers/fakeTenantState')).tenantHookMock());
vi.mock('@/hooks/useLanguage', async () => (await import('./helpers/fakeTenantState')).languageHookMock());
vi.mock('@/hooks/useCurrentUser', () => ({
  useCurrentUser: () => ({ user: null, isLoading: false, isProfileChecked: true }),
}));
const invoke = vi.hoisted(() => vi.fn());
vi.mock('@/lib/supabase', () => ({
  supabase: {
    functions: { invoke: (...args: unknown[]) => invoke(...args) },
    auth: { getSession: vi.fn(async () => ({ data: { session: null } })) },
    rpc: vi.fn(async () => ({ data: null, error: null })),
    from: vi.fn(),
  },
}));

const SIGN = '/enrol/complete?engagementId=11111111-1111-4111-8111-111111111111&wt=eyJlaWQiOiJ4In0.c2ln';

function answer(status: string, contractSignPath: string | null) {
  invoke.mockResolvedValue({
    data: {
      request: {
        id: 'r1', label: 'Deposit', amountMinor: 50000, currency: 'ILS', dueDate: null,
        status, paidAt: null, maxInstallments: 1, jobDate: null, jobCancelled: false,
        studio: { name: 'Lumen', language: 'en', primaryColor: null, accentColor: null, logoUrl: null },
        paymentProvider: 'ypay', onlinePaymentAvailable: true, contractSignPath,
      },
    },
    error: null,
  });
}

describe('the contract link survives the card page', () => {
  beforeEach(async () => {
    setTenant('photographer');
    await setLanguage('en');
    invoke.mockReset();
  });

  it('coming back from the card page, with no navigation state, still offers the contract', async () => {
    answer('paid', SIGN);
    renderInApp(<PublicPayRequest token={'d'.repeat(48)} result="success" />);
    const link = await screen.findByRole('link', { name: /sign the contract/i });
    expect(link.getAttribute('href')).toBe(SIGN);
  });

  it('no contract to sign: no link', async () => {
    answer('sent', null);
    renderInApp(<PublicPayRequest token={'d'.repeat(48)} result={null} />);
    expect(await screen.findByText('Deposit')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /sign the contract/i })).toBeNull();
  });
});
