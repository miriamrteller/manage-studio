// @vitest-environment jsdom
/**
 * Deposit at booking (owner, 22 Dec 2026: classes, bookings and quotes as drawn, step 3): a package
 * clients book at a time can take its deposit when they book, with the rest due on the day.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { I18nextProvider } from 'react-i18next';
import type { ReactElement } from 'react';
import { bookingBalanceLabel, bookingPayment, bookingRestMinor } from '@shared/packageBooking';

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
import { BookingLaterNote } from '@/features/enrolment/components/BookingLaterNote';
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

const editable = (extra: Record<string, unknown> = {}) => ({
  ...pkg('a', 'Facial'), is_public: true, status: 'active', photos_included: 0, deposit_percent: null,
  booking_deposit: false, ...extra,
});

describe('the rule', () => {
  const appt = { offering_type: 'appointment', booking_deposit: true, deposit_percent: 30 };

  it('full price unless the package takes a deposit at booking', () => {
    expect(bookingPayment({ ...appt, booking_deposit: false }, 50000, true)).toEqual({ nowMinor: 50000, laterMinor: 0 });
    expect(bookingPayment({ ...appt, offering_type: 'class' }, 50000, true)).toEqual({ nowMinor: 50000, laterMinor: 0 });
    expect(bookingPayment({ ...appt, deposit_percent: 0 }, 50000, true)).toEqual({ nowMinor: 50000, laterMinor: 0 });
    expect(bookingPayment({ ...appt, deposit_percent: 100 }, 50000, true)).toEqual({ nowMinor: 50000, laterMinor: 0 });
  });

  it('the deposit uses the same rule as quotes, and the rest adds up to the price', () => {
    expect(bookingPayment(appt, 50000, true)).toEqual({ nowMinor: 15000, laterMinor: 35000 });
    expect(bookingPayment({ ...appt, deposit_percent: null }, 50000, true)).toEqual({ nowMinor: 15000, laterMinor: 35000 });
    const odd = bookingPayment({ ...appt, deposit_percent: 33 }, 12345, true);
    expect(odd.nowMinor + odd.laterMinor).toBe(12345);
  });

  it('no booked time: the full price, so a deposit is never left with nothing owed', () => {
    expect(bookingPayment(appt, 50000, false)).toEqual({ nowMinor: 50000, laterMinor: 0 });
    expect(bookingRestMinor({ pkg: appt, priceMinor: 50000, discountRow: null, hasBookedTime: false, paidMinor: 15000 }).restMinor).toBe(0);
  });

  it('a coupon comes off the price once: the rest is the discounted price less the deposit', () => {
    // A first-payment coupon of 100 off a 500 booking: 400 to pay, 30% deposit = 120, rest 280.
    const coupon = { discount_minor: 0, first_discount_minor: 10000, discount_lines: [{ kind: 'coupon', amount_minor: 10000, first_only: true, code: 'WELCOME' }] };
    const deposit = bookingPayment(appt, 40000, true);
    expect(deposit).toEqual({ nowMinor: 12000, laterMinor: 28000 });
    expect(bookingRestMinor({ pkg: appt, priceMinor: 50000, discountRow: coupon, hasBookedTime: true, paidMinor: deposit.nowMinor }))
      .toEqual({ totalMinor: 40000, restMinor: 28000 });
  });

  it('nothing is owed when paid in full, or for a package without a deposit', () => {
    expect(bookingRestMinor({ pkg: appt, priceMinor: 50000, discountRow: null, hasBookedTime: true, paidMinor: 50000 }).restMinor).toBe(0);
    expect(bookingRestMinor({ pkg: { ...appt, booking_deposit: false }, priceMinor: 50000, discountRow: null, hasBookedTime: true, paidMinor: 15000 }).restMinor).toBe(0);
    expect(bookingRestMinor({ pkg: appt, priceMinor: 50000, discountRow: null, hasBookedTime: true, paidMinor: 15000 }).restMinor).toBe(35000);
  });

  it('names the balance in the client\u2019s language', () => {
    expect(bookingBalanceLabel('en', 'Facial')).toBe('Balance: Facial');
    expect(bookingBalanceLabel('he', 'טיפול פנים')).toBe('יתרה: טיפול פנים');
  });
});

describe('the Packages page', () => {
  it('a bookings studio: starts on the full price, and can take a deposit instead', async () => {
    h.profile = { paymentFlow: 'recurring', teachesClasses: false, familyAccounts: false, clientBooking: true };
    h.list = [editable()];
    renderAt(<BookingServicesPage />, '/admin/bookings/packages');
    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    expect(screen.getByRole('radio', { name: /The full price/ })).toBeChecked();
    expect(screen.queryByText('Deposit (%)')).toBeNull();
    fireEvent.click(screen.getByRole('radio', { name: /A deposit, then the rest on the day/ }));
    expect(screen.getByText('Deposit (%)')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^Save/ }));
    await waitFor(() => expect(h.update).toHaveBeenCalledTimes(1));
    expect((h.update.mock.calls[0] as unknown[])[2]).toMatchObject({ booking_deposit: true, deposit_percent: 30 });
  });

  it('a quote package has no deposit-at-booking choice until it is booked at a time', async () => {
    h.list = [editable({ deposit_percent: 30 })];
    renderAt(<BookingServicesPage />, '/admin/bookings/packages');
    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    expect(screen.queryByTestId('booking-pay')).toBeNull();
    fireEvent.click(screen.getByRole('radio', { name: /Pick a time and book/ }));
    expect(screen.getByTestId('booking-pay')).toBeTruthy();
  });

  it('shows the deposit on the list and has Hebrew text', async () => {
    h.profile = { paymentFlow: 'recurring', teachesClasses: false, familyAccounts: false, clientBooking: true };
    h.list = [editable({ booking_deposit: true, deposit_percent: 40 })];
    renderAt(<BookingServicesPage />, '/admin/bookings/packages');
    expect(await screen.findByText(/Deposit 40% when booking/)).toBeTruthy();
    cleanup();
    await i18n.changeLanguage('he');
    renderAt(<BookingServicesPage />, '/admin/bookings/packages');
    fireEvent.click(await screen.findByRole('button', { name: 'עריכה' }));
    expect(screen.getByRole('radio', { name: /מקדמה, ואת היתרה ביום עצמו/ })).toBeChecked();
  });
});

describe('checkout', () => {
  it('tells the client what is left and when, in EN and HE', async () => {
    const later = { amountMinor: 35000, dueDate: '2027-03-10' };
    render(<I18nextProvider i18n={i18n}><BookingLaterNote later={later} currency="ILS" /></I18nextProvider>);
    expect(screen.getByTestId('booking-later').textContent).toMatch(/The rest, .*350.*, is due on 10 March 2027/);
    cleanup();
    await i18n.changeLanguage('he');
    render(<I18nextProvider i18n={i18n}><BookingLaterNote later={later} currency="ILS" /></I18nextProvider>);
    expect(screen.getByTestId('booking-later').textContent).toMatch(/את היתרה/);
  });

  it('shows nothing when the full price is paid', () => {
    render(<I18nextProvider i18n={i18n}><BookingLaterNote later={null} currency="ILS" /></I18nextProvider>);
    expect(screen.queryByTestId('booking-later')).toBeNull();
    render(<I18nextProvider i18n={i18n}><BookingLaterNote later={{ amountMinor: 100, dueDate: '2027-03-10' }} laterMinor={0} currency="ILS" /></I18nextProvider>);
    expect(screen.queryByTestId('booking-later')).toBeNull();
  });
});
