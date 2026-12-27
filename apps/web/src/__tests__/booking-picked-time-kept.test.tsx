/**
 * The public booking page kept clearing a time picked right as the page finished loading.
 * The picked time was cleared by an effect on "package changed", and effects run after the
 * screen is drawn, so a time picked in between was wiped. It showed up as the
 * prefill-enrolment "row 18" test timing out in CI now and then (24 Dec 2026).
 *
 * This calendar picks its time while it is being put on screen (before effects run),
 * which is the in-between moment, every time.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { I18nextProvider } from 'react-i18next';
import { useLayoutEffect } from 'react';

vi.mock('@/features/whats-new/useEarlyFeatures', () => ({ useIsReleased: () => () => false }));
vi.mock('@/hooks/useCurrentUser', () => ({
  useCurrentUser: () => ({ user: null, isLoading: false, isProfileChecked: true }),
}));
vi.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: vi.fn(async () => ({ data: null, error: null })),
    functions: { invoke: vi.fn(async () => ({ data: null, error: null })) },
    auth: { getSession: vi.fn(async () => ({ data: { session: null } })) },
    from: vi.fn(),
  },
}));
vi.mock('@/hooks/useTenant', () => {
  const tenant = { id: 't-1', name: 'Studio', subdomain: 'studio', vertical: 'dance-studio' };
  return { useTenant: () => tenant, useTenantQuery: () => ({ tenant, isLoading: false, notFound: false }) };
});
vi.mock('@/lib/resolveTenantSubdomain', () => ({ resolveTenantSubdomain: () => 'studio' }));
vi.mock('@/legal/useLegalDocument', () => ({ useLegalLang: () => 'en' }));
vi.mock('@/components/PrivacyNotice', () => ({ PrivacyNotice: () => null }));
vi.mock('@/features/crm/hooks/useLeadFormQuestions', () => ({ useLeadFormQuestions: () => ({ questions: [] }) }));
vi.mock('@/features/scheduling/hooks/useIsNarrowViewport', () => ({ useIsNarrowViewport: () => false }));
vi.mock('@/features/scheduling/bookingService', () => ({
  BookingService: {
    listBookableOfferings: async () => [
      { id: 'off-1', name: 'Private lesson', duration_mins: 60, price_minor: 10000, currency: 'ILS', online_booking: true, price_display: 'show' },
      { id: 'off-2', name: 'Group lesson', duration_mins: 60, price_minor: 5000, currency: 'ILS', online_booking: true, price_display: 'show' },
    ],
  },
}));
const SLOT = { starts_at: '2026-12-01T10:00:00Z', ends_at: '2026-12-01T11:00:00Z' };
vi.mock('@/features/scheduling/components/BookingCalendar', () => ({
  BookingCalendar: ({ onSelectSlot, offeringId }: { onSelectSlot: (s: unknown) => void; offeringId: string }) => {
    // Picks before the page's effects run: the moment a quick tap lands in on a slow phone.
    useLayoutEffect(() => {
      if (offeringId === 'off-1') onSelectSlot(SLOT);
    }, []); // eslint-disable-line react-hooks/exhaustive-deps
    return <span>calendar for {offeringId}</span>;
  },
}));

import i18n from '@/i18n/i18n';
import BookingPage from '@/pages/BookingPage';

function renderPage() {
  return render(
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={['/book']}>
          <BookingPage />
        </MemoryRouter>
      </QueryClientProvider>
    </I18nextProvider>,
  );
}

afterEach(cleanup);

describe('booking page: a time picked as the page loads is kept', () => {
  it('keeps the time and shows the details form', async () => {
    renderPage();
    await screen.findByText('calendar for off-1');
    expect(await screen.findByText(i18n.t('scheduling.book.your_details'))).toBeInTheDocument();
  });

  it('choosing another package still clears the time', async () => {
    renderPage();
    await screen.findByText(i18n.t('scheduling.book.your_details'));
    fireEvent.click(screen.getByRole('button', { name: /Group lesson/ }));
    await screen.findByText('calendar for off-2');
    expect(screen.queryByText(i18n.t('scheduling.book.your_details'))).not.toBeInTheDocument();
  });
});
