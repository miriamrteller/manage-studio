// @vitest-environment jsdom
import type { ReactNode } from 'react';
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { FinanceHub } from '@/features/finance-admin/components/FinanceHub';
import {
  navigationConfig,
  canAccessRoute,
} from '@/components/Navigation/navigationConfig';

vi.mock('react-router-dom', () => ({
  useNavigate: () => vi.fn(),
  useSearchParams: () => [new URLSearchParams(), vi.fn()] as const,
  Link: ({ children, ...props }: { children: ReactNode }) => <a {...props}>{children}</a>,
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: { language: 'en' },
  }),
}));

const features = vi.hoisted(() => ({ on: new Set<string>(['offerings:structure.configure']) }));

vi.mock('@/hooks/useHasFeature', () => ({
  useHasFeature: () => ({ hasFeature: (key: string) => features.on.has(key), isLoading: false }),
}));

vi.mock('@/hooks/useEntityLabels', () => ({
  useEntityLabels: () => ({ vertical: 'dance-studio' }),
}));

function renderWithClient(ui: ReactNode) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(<QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>);
}

afterEach(() => {
  cleanup();
  features.on = new Set(['offerings:structure.configure']);
});

describe('finance-admin shell (F1)', () => {
  it('FinanceHub has one heading and no "Manage" cards (the tabs above go there; audit C1)', () => {
    renderWithClient(<FinanceHub />);
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('finance.hub.title');
    expect(screen.queryByText('finance.hub.card_payments')).not.toBeInTheDocument();
    expect(screen.queryByText('finance.hub.card_expenses')).not.toBeInTheDocument();
  });

  it('shows outstanding enrolments only when the studio has levels, terms and sessions switched on', () => {
    renderWithClient(<FinanceHub />);
    expect(screen.getByText('finance.hub.outstanding_title')).toBeInTheDocument();
    cleanup();

    features.on = new Set();
    renderWithClient(<FinanceHub />);
    expect(screen.queryByText('finance.hub.outstanding_title')).not.toBeInTheDocument();
    expect(screen.queryByText('finance.hub.no_active_season')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1 })).toBeInTheDocument();
  });

  it('includes finance nav item for tenant_admin', () => {
    const financeItem = navigationConfig.find((item) => item.path === '/admin/finance');
    expect(financeItem).toBeDefined();
    // The Overview tab of the Finance menu line.
    expect(financeItem?.area).toBe('finance');
    expect(financeItem?.labelKey).toBe('nav.tab.overview');
    expect(canAccessRoute(['tenant_admin'], financeItem!.requiredRoles)).toBe(true);
    expect(canAccessRoute(['parent'], financeItem!.requiredRoles)).toBe(false);
  });
});
