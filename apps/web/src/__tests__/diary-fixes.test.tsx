// @vitest-environment jsdom
/**
 * Diary fixes from the Diary and bookings audit (21 Dec 2026), on the week and day Diary every
 * studio has had since 1 Jan 2027: a booking opens with its buttons on a phone, no greyed
 * "Add to Google Calendar" when Google isn't connected, the page line isn't repeated, and in
 * Booking settings the hours follow the ticks (not the business type) and the days-off hint fits
 * studios that take requests. EN + HE.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, within } from '@testing-library/react';
import { fireEvent } from '@testing-library/react';
import AdminAppointmentsPage from '@/pages/AdminAppointmentsPage';
import BookingSettingsPage from '@/pages/BookingSettingsPage';
import { studioDate } from '@shared/studioTime';
import { renderInApp, setLanguage, setTenant } from './helpers/verticalHarness';
import { useTenant } from '@/hooks/useTenant';

const view = vi.hoisted(() => ({ narrow: false }));
vi.mock('@/features/scheduling/hooks/useIsNarrowViewport', () => ({ useIsNarrowViewport: () => view.narrow }));
vi.mock('@/hooks/useTenant', async () => (await import('./helpers/fakeTenantState')).tenantHookMock());
vi.mock('@/hooks/useLanguage', async () => (await import('./helpers/fakeTenantState')).languageHookMock());
vi.mock('@/lib/supabase', () => ({ supabase: { from: vi.fn(), rpc: vi.fn(), functions: { invoke: vi.fn() } } }));
vi.mock('@/hooks/useFeatureGate', () => ({ useFeatureGate: () => ({ hasFeature: () => true, isLoading: false }) }));
vi.mock('@/features/scheduling/components/BookingHoursSection', () => ({ BookingHoursSection: () => <p>hours-card</p> }));
vi.mock('@/features/scheduling/components/GoogleCalendarSettings', () => ({ GoogleCalendarSettings: () => null }));
vi.mock('@/features/scheduling/googleCalendarService', () => ({
  GoogleCalendarService: { getConnection: async () => ({ connected: false }), syncAppointment: vi.fn() },
}));
vi.mock('@/features/scheduling/bookingSettingsService', async (orig) => {
  const real = await orig<typeof import('@/features/scheduling/bookingSettingsService')>();
  return {
    ...real,
    BookingSettingsService: {
      getSettings: async () => ({ ...real.DEFAULT_BOOKING_SETTINGS, is_booking_enabled: true }),
      getHours: async () => [],
      saveSettings: vi.fn(),
      saveHours: vi.fn(),
    },
  };
});
vi.mock('@/features/scheduling/appointmentsService', () => ({
  AppointmentsService: {
    list: async () => [
      {
        id: 'a1',
        booked_starts_at: `${studioDate()}T08:00:00.000Z`,
        booked_ends_at: `${studioDate()}T09:00:00.000Z`,
        payment_received_at: null,
        offering_name: 'Facial',
        client_name: 'Sample Client',
        client_email: 'client@example.test',
        person_id: null,
        status: 'pending_payment',
        cancellation_reason: null,
        penalty_applied_at: null,
        google_event_id: null,
        price_minor: 35000,
        currency: 'ILS',
      },
    ],
  },
}));
vi.mock('@/features/crm/hooks/useLeads', () => ({ useLeads: () => ({ leads: [] }) }));
vi.mock('@/features/scheduling/service', () => ({
  ScheduleService: { listUpcomingBlocks: async () => [], createBlock: vi.fn(),
    deleteBlock: vi.fn(),
    // Today, so the booking is always in the Diary's week and day.
    listEvents: async () => [
      { id: 'appt-a1', event_type: 'appointment', title: 'Facial — Sample Client', starts_at: `${studioDate()}T08:00:00.000Z`, ends_at: `${studioDate()}T09:00:00.000Z`, ref_id: 'a1', offering_id: 'o1' },
    ],
  },
}));

function narrow(on: boolean) {
  view.narrow = on;
}

describe('Diary fixes', () => {
  beforeEach(async () => {
    narrow(false);
    await setLanguage('en');
  });

  it('on a phone, a booking opens from the day list with its buttons', async () => {
    narrow(true);
    setTenant('beautician');
    renderInApp(<AdminAppointmentsPage />, { path: '/admin/bookings/diary' });
    expect(await screen.findByRole('list', { name: 'Pick a day' })).toBeTruthy();
    fireEvent.click(await screen.findByText('Facial — Sample Client'));
    const card = await screen.findByTestId('diary-selected');
    expect(within(card).getByRole('button', { name: 'Cancel' })).toBeTruthy();
    expect(within(card).getByRole('button', { name: /Record a payment/ })).toBeTruthy();
    expect(within(card).getByText('Awaiting payment')).toBeTruthy();
  });

  it('shows no Add to Google Calendar button while Google is not connected', async () => {
    setTenant('beautician');
    renderInApp(<AdminAppointmentsPage />, { path: '/admin/bookings/diary' });
    fireEvent.click(await screen.findByText('Facial — Sample Client'));
    await screen.findByRole('button', { name: 'Cancel' });
    expect(screen.queryByRole('button', { name: 'Add to Google Calendar' })).toBeNull();
  });

  it('says what the Diary is for once, not twice', async () => {
    setTenant('beautician');
    renderInApp(<AdminAppointmentsPage />, { path: '/admin/bookings/diary' });
    await screen.findByRole('heading', { name: 'Diary' });
    expect(screen.queryByText('Everything with a date: requests to confirm, what’s coming up, and your days off.')).toBeNull();
  });

  it('booking hours follow the ticks: Appointments without Projects', async () => {
    // A studio of any type with only Appointments ticked gets the hours.
    setTenant('dance');
    const tenant = useTenant() as unknown as { profile: Record<string, unknown> };
    tenant.profile = { paymentFlow: 'recurring', teachesClasses: true, familyAccounts: true, clientBooking: true };
    renderInApp(<BookingSettingsPage />, { path: '/admin/bookings/diary/settings' });
    expect(await screen.findByText('hours-card')).toBeTruthy();
  });

  it('a studio that takes requests gets the days hint, in EN and HE', async () => {
    setTenant('photographer');
    renderInApp(<BookingSettingsPage />, { path: '/admin/bookings/diary/settings' });
    expect(await screen.findByText("Add the days you can't work. Clients sending a request won't be able to pick them.")).toBeTruthy();
  });

  it('has the days hint in Hebrew', async () => {
    await setLanguage('he');
    setTenant('photographer');
    renderInApp(<BookingSettingsPage />, { path: '/admin/bookings/diary/settings' });
    expect(await screen.findByText(/לקוחות ששולחים בקשה לא יוכלו לבחור אותם/)).toBeTruthy();
  });
});
