// @vitest-environment jsdom
/**
 * Bug 24 Dec 2026 (workflow audit): the pay page shown in Hebrew wrote its dates in English
 * ("20 Dec 2026") and told screen readers the page was in the studio's language, because it
 * formatted with the studio's language instead of the one the page is shown in.
 * Run: pnpm -C apps/web test pay-page-one-language
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { renderInApp, setLanguage, setTenant } from './helpers/verticalHarness';
import { PublicPayRequest } from '@/features/jobs/components/PublicPayRequest';
import { formatDueDate } from '@/features/jobs/lib/jobPaymentFormat';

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

describe('the pay page speaks one language', () => {
  beforeEach(async () => {
    setTenant('photographer');
    invoke.mockResolvedValue({
      data: {
        request: {
          id: 'r1', label: 'Deposit', amountMinor: 50000, currency: 'ILS', dueDate: '2026-12-20',
          status: 'sent', paidAt: null, maxInstallments: 1, jobDate: null, jobCancelled: false,
          studio: { name: 'Lumen', language: 'en', primaryColor: null, accentColor: null, logoUrl: null },
          paymentProvider: 'ypay', onlinePaymentAvailable: true,
        },
      },
      error: null,
    });
  });

  it('a Hebrew page writes its dates in Hebrew and says it is in Hebrew, even for an English studio', async () => {
    await setLanguage('he');
    renderInApp(<PublicPayRequest token={'d'.repeat(48)} result={null} />);
    const hebrewDate = formatDueDate('2026-12-20', 'he');
    expect(await screen.findByText(new RegExp(hebrewDate))).toBeInTheDocument();
    expect(screen.queryByText(new RegExp(formatDueDate('2026-12-20', 'en')))).toBeNull();
    expect(screen.getByRole('heading', { level: 1 }).closest('[lang]:not(bdi)')?.getAttribute('lang')).toBe('he');
    // The studio's own words keep the studio's language.
    expect(screen.getByText('Deposit').getAttribute('lang')).toBe('en');
  });
});
