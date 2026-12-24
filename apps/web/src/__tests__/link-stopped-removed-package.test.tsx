// @vitest-environment jsdom
/**
 * Bug 24 Dec 2026 (workflow audit, links that stopped working): a link to a package the studio
 * no longer offers said only "This studio doesn't take online bookings". Now it says the
 * package isn't offered any more, and the page still offers the enquiry.
 * Run: pnpm -C apps/web test link-stopped-removed-package
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { I18nextProvider } from 'react-i18next';

const tenant = { id: 't1', subdomain: 'lens', vertical: 'photographer', profile: { paymentFlow: 'project', teachesClasses: false, familyAccounts: false, clientBooking: true } };
vi.mock('@/hooks/useTenant', () => ({
  useTenant: () => tenant,
  useTenantQuery: () => ({ tenant, isLoading: false }),
}));
vi.mock('@/hooks/useFeatureGate', () => ({ useFeatureGate: () => ({ hasFeature: () => false, isLoading: false }) }));
vi.mock('@/features/scheduling/bookingService', () => ({ BookingService: { listBookableOfferings: async () => [] } }));
vi.mock('@/features/scheduling/hooks/useIsNarrowViewport', () => ({ useIsNarrowViewport: () => true }));

import i18n from '@/i18n/i18n';
import BookingPage from '@/pages/BookingPage';

describe('a link to a removed package', () => {
  it('says the package is not offered any more, and still offers the enquiry', async () => {
    await i18n.changeLanguage('en');
    render(
      <I18nextProvider i18n={i18n}>
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <MemoryRouter initialEntries={['/book/gone-package']}>
            <Routes><Route path="/book/:offeringId" element={<BookingPage />} /></Routes>
          </MemoryRouter>
        </QueryClientProvider>
      </I18nextProvider>,
    );
    expect(await screen.findByText(/This package isn't offered any more/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Send an enquiry' })).toHaveAttribute('href', '/inquire');
  });
});
