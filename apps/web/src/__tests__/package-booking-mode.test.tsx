// @vitest-environment jsdom
/**
 * Each package says how clients book it (owner, 22 Dec 2026: classes, bookings and quotes as drawn):
 * pick a time and book, or ask for a quote. A package that hasn't chosen does what it did before.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { I18nextProvider } from 'react-i18next';
import type { ReactElement } from 'react';
import { packageBookingMode, studioBooksTimes } from '@shared/packageBooking';

const h = vi.hoisted(() => ({
  offerings: [] as Array<Record<string, unknown>>,
  list: [] as Array<Record<string, unknown>>,
  update: vi.fn(async () => ({})),
  profile: { paymentFlow: 'project', teachesClasses: false, familyAccounts: false, clientBooking: true },
}));
vi.mock('@/features/whats-new/useEarlyFeatures', () => ({ useIsReleased: () => () => true }));
vi.mock('@/hooks/useTenant', () => ({
  useTenant: () => ({ id: 't1', name: 'Studio', subdomain: 'studio', vertical: 'generic', currency: 'ILS', profile: h.profile }),
  useTenantQuery: () => ({ tenant: { id: 't1', subdomain: 'studio', profile: h.profile }, isLoading: false }),
}));
vi.mock('@/hooks/useHasFeature', () => ({
  useHasFeature: () => ({ hasFeature: () => true, hasAnyFeature: () => true, isLoading: false }),
}));
vi.mock('@/features/jobs/hooks/usePhotoShop', () => ({ usePhotoShopEnabled: () => false }));
vi.mock('@/features/scheduling/bookingService', () => ({
  BookingService: { listBookableOfferings: async () => h.offerings },
}));
vi.mock('@/features/scheduling/servicesService', async (orig) => {
  const real = await orig<typeof import('@/features/scheduling/servicesService')>();
  return { ...real, ServicesService: { list: async () => h.list, create: vi.fn(), update: h.update, remove: vi.fn() } };
});
vi.mock('@/features/scheduling/components/SlotPicker', () => ({ SlotPicker: () => <p>slot-picker</p> }));
vi.mock('@/features/scheduling/components/ShootRequestForm', () => ({
  ShootRequestForm: ({ offerings, initialOfferingId }: { offerings: Array<{ id: string }>; initialOfferingId: string | null }) => (
    <p>request-form:{offerings.map((o) => o.id).join(',')}:{initialOfferingId ?? 'none'}</p>
  ),
}));
vi.mock('@/features/scheduling/hooks/useIsNarrowViewport', () => ({ useIsNarrowViewport: () => false }));
vi.mock('@/lib/supabase', () => ({ supabase: { functions: { invoke: vi.fn() }, rpc: vi.fn(), from: vi.fn() } }));
vi.mock('@/hooks/useSignedInPrefill', () => ({ useSignedInPrefill: () => ({}), useFillWhenEmpty: () => {} }));

import i18n from '@/i18n/i18n';
import BookingPage from '@/pages/BookingPage';
import BookingServicesPage from '@/pages/BookingServicesPage';

const pkg = (id: string, name: string, extra: Record<string, unknown> = {}) => ({
  id, name, duration_mins: 60, price_minor: 50000, currency: 'ILS', location: null,
  online_booking: true, price_display: 'show', quote_request: null, ...extra,
});

function renderAt(ui: ReactElement, url: string) {
  return render(
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={[url]}>
          <Routes>
            <Route path="/book" element={ui} />
            <Route path="/book/:offeringId" element={ui} />
            <Route path="/admin/bookings/packages" element={ui} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    </I18nextProvider>,
  );
}

beforeEach(async () => {
  cleanup();
  h.update.mockClear();
  h.profile = { paymentFlow: 'project', teachesClasses: false, familyAccounts: false, clientBooking: true };
  await i18n.changeLanguage('en');
});

describe('the rule', () => {
  it('a package that has not chosen does what it did before', () => {
    expect(packageBookingMode({ quote_request: null, online_booking: true }, true)).toBe('quote');
    expect(packageBookingMode({ quote_request: null, online_booking: true }, false)).toBe('book');
    expect(packageBookingMode({ quote_request: null, online_booking: false }, false)).toBe('enquire');
  });
  it('a package can choose; quotes only exist with Projects ticked', () => {
    expect(packageBookingMode({ quote_request: false, online_booking: true }, true)).toBe('book');
    expect(packageBookingMode({ quote_request: true, online_booking: true }, true)).toBe('quote');
    expect(packageBookingMode({ quote_request: true, online_booking: true }, false)).toBe('book');
  });
  it('booking hours follow Appointments, and Projects studios get them once packages choose', () => {
    expect(studioBooksTimes({ appointments: true, projects: true }, false)).toBe(false);
    expect(studioBooksTimes({ appointments: true, projects: true }, true)).toBe(true);
    expect(studioBooksTimes({ appointments: false, projects: true }, true)).toBe(false);
  });
});

describe('the Book page', () => {
  it('all quote packages: the request form, as before', async () => {
    h.offerings = [pkg('a', 'Wedding'), pkg('b', 'Family')];
    renderAt(<BookingPage />, '/book');
    expect(await screen.findByText('request-form:a,b:none')).toBeTruthy();
  });

  it('a mix: times for the bookable ones, and Ask for a quote for the rest', async () => {
    h.offerings = [pkg('a', 'Wedding'), pkg('b', 'Mini session', { quote_request: false })];
    renderAt(<BookingPage />, '/book');
    expect(await screen.findByText('slot-picker')).toBeTruthy();
    const quotes = screen.getByTestId('quote-packages');
    expect(quotes).toHaveTextContent('Wedding');
    expect(screen.getByRole('link', { name: 'Ask for a quote' })).toHaveAttribute('href', '/book/a');
  });

  it('a link to a quote package opens the request form with it chosen', async () => {
    h.offerings = [pkg('a', 'Wedding'), pkg('b', 'Mini session', { quote_request: false })];
    renderAt(<BookingPage />, '/book/a');
    expect(await screen.findByText('request-form:a:a')).toBeTruthy();
  });
});

describe('the Packages page', () => {
  it('starts on what the package does today and saves the choice', async () => {
    h.list = [{ ...pkg('a', 'Wedding'), is_public: true, status: 'active', photos_included: 0, deposit_percent: 30 }];
    renderAt(<BookingServicesPage />, '/admin/bookings/packages');
    expect(await screen.findByText(/Quote/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    expect(screen.getByRole('radio', { name: /Ask for a quote/ })).toBeChecked();
    fireEvent.click(screen.getByRole('radio', { name: /Pick a time and book/ }));
    fireEvent.click(screen.getByRole('button', { name: /^Save/ }));
    await waitFor(() => expect(h.update).toHaveBeenCalledTimes(1));
    expect((h.update.mock.calls[0] as unknown[])[2]).toMatchObject({ quote_request: false, online_booking: true });
  });

  it('has Hebrew text', async () => {
    await i18n.changeLanguage('he');
    h.list = [{ ...pkg('a', 'Wedding'), is_public: true, status: 'active', photos_included: 0, deposit_percent: 30 }];
    renderAt(<BookingServicesPage />, '/admin/bookings/packages');
    fireEvent.click(await screen.findByRole('button', { name: 'עריכה' }));
    expect(screen.getByRole('radio', { name: /בקשת הצעת מחיר/ })).toBeChecked();
  });
});
