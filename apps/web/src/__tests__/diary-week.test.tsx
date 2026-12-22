// @vitest-environment jsdom
/**
 * The Diary (plan phase 2, 21 Dec 2026): the week with classes, bookings and blocked time,
 * "Needs you" beside it, tap to act, a day list on a phone, and Booking settings. EN + HE.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, screen, within } from '@testing-library/react';
import AdminAppointmentsPage from '@/pages/AdminAppointmentsPage';
import { renderInApp, setLanguage, setTenant } from './helpers/verticalHarness';
import { addStudioDays, studioDate } from '@shared/studioTime';
import { weekStartOf } from '@/features/scheduling/lib/diaryTime';

const view = vi.hoisted(() => ({ narrow: false }));
const modes = vi.hoisted(() => ({ classes: true, projects: true, appointments: true, families: false }));
vi.mock('@/hooks/useWorkModes', () => ({ useWorkModes: () => modes }));
vi.mock('@/features/scheduling/hooks/useIsNarrowViewport', () => ({ useIsNarrowViewport: () => view.narrow }));
vi.mock('@/features/whats-new/useEarlyFeatures', () => ({ useIsReleased: () => () => true }));
vi.mock('@/hooks/useTenant', async () => (await import('./helpers/fakeTenantState')).tenantHookMock());
vi.mock('@/hooks/useLanguage', async () => (await import('./helpers/fakeTenantState')).languageHookMock());
vi.mock('@/lib/supabase', () => ({ supabase: { from: vi.fn(), rpc: vi.fn(), functions: { invoke: vi.fn() } } }));
vi.mock('@/hooks/useFeatureGate', () => ({ useFeatureGate: () => ({ hasFeature: () => true, isLoading: false }) }));
vi.mock('@/features/scheduling/googleCalendarService', () => ({
  GoogleCalendarService: { getConnection: async () => ({ connected: false }), syncAppointment: vi.fn() },
}));
vi.mock('@/features/scheduling/components/BookForClientPanel', () => ({ BookForClientPanel: () => null }));
vi.mock('@/features/attendance/components/ClassRegister', () => ({ ClassRegister: () => <p>register-open</p> }));
vi.mock('@/features/scheduling/components/diary/MoveBookingPanel', () => ({ MoveBookingPanel: () => <p>move-open</p> }));
vi.mock('@/features/scheduling/bookingSettingsService', async (orig) => {
  const real = await orig<typeof import('@/features/scheduling/bookingSettingsService')>();
  return { ...real, BookingSettingsService: { getSettings: async () => null, getHours: async () => [] } };
});

// Monday of this week, 10:00 and 12:00 Israel time (UTC+2 in winter, +3 in summer: kept
// as plain hours so the test checks layout, not the clock).
const monday = addStudioDays(weekStartOf(studioDate()), 1);
const sunday = weekStartOf(studioDate());
// Today, so it is always in this week and still counts as coming up.
const later = studioDate();

vi.mock('@/features/scheduling/appointmentsService', () => ({
  AppointmentsService: {
    list: async () => [
      {
        id: 'a1',
        booked_starts_at: `${later}T08:00:00.000Z`,
        booked_ends_at: `${later}T09:00:00.000Z`,
        offering_name: 'Facial',
        client_name: 'Sample Client',
        client_email: 'client@example.test',
        person_id: null,
        status: 'pending_payment',
        cancellation_reason: null,
        penalty_applied_at: null,
        google_event_id: null,
        payment_received_at: null,
        price_minor: 35000,
        currency: 'ILS',
      },
    ],
  },
}));
vi.mock('@/features/crm/hooks/useLeads', () => ({
  useLeads: () => ({ leads: [{ id: 'l1', name: 'Sample Lead', event_date: '2099-01-10', offering_id: 'o1', converted_account_id: null, stage: 'new' }] }),
}));
const deleteBlock = vi.hoisted(() => vi.fn(async () => {}));
vi.mock('@/features/scheduling/service', () => ({
  ScheduleService: {
    listUpcomingBlocks: async () => [],
    createBlock: vi.fn(),
    deleteBlock,
    listEvents: async () => [
      { id: `offering-c1-${sunday}`, event_type: 'class', title: 'Mini ballet', starts_at: `${sunday}T14:00:00.000Z`, ends_at: `${sunday}T14:40:00.000Z`, ref_id: 'c1', offering_id: 'c1' },
      { id: 'block-b1', event_type: 'blocked', title: 'Dentist', starts_at: `${monday}T10:00:00.000Z`, ends_at: `${monday}T11:00:00.000Z`, ref_id: 'b1', offering_id: null },
      { id: 'appt-a1', event_type: 'appointment', title: 'Facial — Sample Client', starts_at: `${later}T08:00:00.000Z`, ends_at: `${later}T09:00:00.000Z`, ref_id: 'a1', offering_id: 'o1' },
    ],
  },
}));

describe('The Diary week', () => {
  beforeEach(async () => {
    view.narrow = false;
    Object.assign(modes, { classes: true, projects: true, appointments: true });
    window.localStorage.clear();
    deleteBlock.mockClear();
    setTenant('beautician');
    await setLanguage('en');
  });

  it('shows classes, bookings and blocked time in the week, and what needs you', async () => {
    renderInApp(<AdminAppointmentsPage />, { path: '/admin/bookings/diary' });
    const week = await screen.findByTestId('diary-week');
    expect(await within(week).findByText('Mini ballet')).toBeTruthy();
    expect(within(week).getByText('Dentist')).toBeTruthy();
    // Needs you: the shoot request and the booking waiting for payment.
    expect(screen.getByRole('link', { name: 'Confirm' })).toHaveAttribute('href', '/admin/leads?lead=l1&confirm=1');
    expect(screen.getByText('Waiting for payment')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Booking settings' })).toHaveAttribute('href', '/admin/bookings/diary/settings');
  });

  it('a booking opens with its buttons; a class opens its register; a block can be removed', async () => {
    renderInApp(<AdminAppointmentsPage />, { path: '/admin/bookings/diary' });
    const week = await screen.findByTestId('diary-week');
    fireEvent.click(await within(week).findByText('Facial — Sample Client'));
    const card = screen.getByTestId('diary-selected');
    expect(within(card).getByRole('button', { name: 'Cancel' })).toBeTruthy();
    expect(within(card).getByRole('button', { name: /Record a payment/ })).toBeTruthy();
    fireEvent.click(within(card).getByRole('button', { name: 'Move' }));
    expect(within(card).getByText('move-open')).toBeTruthy();

    fireEvent.click(within(week).getByText('Mini ballet'));
    fireEvent.click(screen.getByRole('button', { name: 'Take the register' }));
    expect(screen.getByText('register-open')).toBeTruthy();

    fireEvent.click(within(week).getByText('Dentist'));
    fireEvent.click(screen.getByRole('button', { name: 'Remove this block' }));
    expect(deleteBlock).toHaveBeenCalled();
  });

  it('a studio with classes and bookings can show just one kind', async () => {
    renderInApp(<AdminAppointmentsPage />, { path: '/admin/bookings/diary' });
    const week = await screen.findByTestId('diary-week');
    expect(await within(week).findByText('Mini ballet')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Classes' }));
    expect(within(week).queryByText('Facial — Sample Client')).toBeNull();
    expect(within(week).getByText('Mini ballet')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Bookings' }));
    expect(within(week).queryByText('Mini ballet')).toBeNull();
    expect(within(week).getByText('Facial — Sample Client')).toBeTruthy();
    // Blocked time always shows.
    expect(within(week).getByText('Dentist')).toBeTruthy();
    expect(window.localStorage.getItem('opalswift.diary.show')).toBe('booking');
  });

  it('a studio without classes sees no classes and no Show filter', async () => {
    Object.assign(modes, { classes: false });
    renderInApp(<AdminAppointmentsPage />, { path: '/admin/bookings/diary' });
    const week = await screen.findByTestId('diary-week');
    expect(await within(week).findByText('Facial — Sample Client')).toBeTruthy();
    expect(within(week).queryByText('Mini ballet')).toBeNull();
    expect(screen.queryByRole('group', { name: 'Show' })).toBeNull();
  });

  it('on a phone shows a day strip and the day list', async () => {
    view.narrow = true;
    renderInApp(<AdminAppointmentsPage />, { path: '/admin/bookings/diary' });
    expect(await screen.findByRole('list', { name: 'Pick a day' })).toBeTruthy();
    expect(screen.queryByTestId('diary-week')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Week' })).toBeNull();
  });

  it('has Hebrew text', async () => {
    await setLanguage('he');
    renderInApp(<AdminAppointmentsPage />, { path: '/admin/bookings/diary' });
    expect(await screen.findByRole('heading', { name: 'מחכה לך' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'חסימת זמן' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'הגדרות הזמנות' })).toBeTruthy();
  });
});
