// @vitest-environment jsdom
/**
 * Record a payment, PR 3: a booking waiting for payment can be recorded as paid directly
 * (cash / transfer / Bit), through the same dialog as the other flows, from the booking in the Diary. record-payment already
 * confirms the booking (finalise-payment checks the slot and activates it). Fakes only.
 * Run: pnpm -C apps/web test record-booking-payment.test.tsx
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';

const { rows, modalProps } = vi.hoisted(() => ({
  rows: [] as Record<string, unknown>[],
  modalProps: { current: null as Record<string, unknown> | null },
}));

vi.mock('@/features/scheduling/hooks/useIsNarrowViewport', () => ({ useIsNarrowViewport: () => false }));
vi.mock('@/hooks/useTenant', () => ({
  // Projects, Appointments not ticked: bookings in the Diary, no booking hours (they follow the ticks).
  useTenant: () => ({ id: 't1', currency: 'ILS', profile: { paymentFlow: 'project', teachesClasses: false, familyAccounts: false, clientBooking: false } }),
  useTenantQuery: () => ({ tenant: { id: 't1', currency: 'ILS' }, isLoading: false }),
}));
vi.mock('@/hooks/useEntityLabels', () => ({
  useEntityLabels: () => ({ vertical: 'beautician', profile: { clientBooking: false } }),
}));
vi.mock('@/features/crm/hooks/useLeads', () => ({ useLeads: () => ({ leads: [] }) }));
vi.mock('@/features/scheduling/components/BlockedTimesEditor', () => ({ BlockedTimesEditor: () => null }));
vi.mock('@/features/scheduling/components/GoogleCalendarSettings', () => ({ GoogleCalendarSettings: () => null }));
vi.mock('@/hooks/useFeatureGate', () => ({ useFeatureGate: () => ({ hasFeature: () => true, isLoading: false }) }));
vi.mock('@/features/scheduling/service', () => ({
  ScheduleService: {
    listUpcomingBlocks: async () => [],
    // The Diary draws the week from these; each booking opens from its own entry.
    listEvents: async () =>
      rows.map((r) => ({ id: `appt-${r.id}`, event_type: 'appointment', title: `${r.offering_name} ${r.id}`, starts_at: r.booked_starts_at, ends_at: r.booked_ends_at, ref_id: r.id, offering_id: 'o1' })),
  },
}));
vi.mock('@/features/scheduling/appointmentsService', () => ({ AppointmentsService: { list: async () => rows, close: vi.fn() } }));
vi.mock('@/features/scheduling/bookingSettingsService', () => ({ BookingSettingsService: { getSettings: async () => null } }));
vi.mock('@/features/scheduling/googleCalendarService', () => ({ GoogleCalendarService: { getConnection: async () => ({ connected: false }) } }));
vi.mock('@/features/finance/components/RecordPaymentModal', () => ({
  RecordPaymentModal: (props: Record<string, unknown>) => {
    modalProps.current = props;
    return <div>record-payment-dialog</div>;
  },
}));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }),
}));

import AdminAppointmentsPage from '../pages/AdminAppointmentsPage';
import { studioDate } from '@shared/studioTime';

afterEach(() => {
  cleanup();
  rows.length = 0;
  modalProps.current = null;
});

const row = (id: string, status: string) => ({
  // Today, so the booking is in the Diary's week.
  id, status, booked_starts_at: `${studioDate()}T09:00:00Z`, booked_ends_at: `${studioDate()}T10:00:00Z`,
  google_event_id: null, payment_received_at: null, cancellation_reason: null, penalty_applied_at: null,
  offering_name: 'Portrait session', price_minor: 45000, currency: 'ILS', client_name: 'Dana', client_email: 'd@x.test',
});

describe('bookings: Record a payment', () => {
  it('a booking waiting for payment offers Record a payment, prefilled with its price', async () => {
    rows.push(row('e1', 'pending_payment'), row('e2', 'active'));
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>
          <AdminAppointmentsPage />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    // A confirmed booking has no Record a payment.
    fireEvent.click(await screen.findByText('Portrait session e2'));
    await screen.findByRole('button', { name: 'scheduling.appointments.cancel' });
    expect(screen.queryByRole('button', { name: 'finance.record_payment.open' })).toBeNull();
    // Only the booking waiting for payment offers it.
    fireEvent.click(screen.getByText('Portrait session e1'));
    fireEvent.click(await screen.findByRole('button', { name: 'finance.record_payment.open' }));
    expect(screen.getByText('record-payment-dialog')).toBeTruthy();
    expect(modalProps.current).toMatchObject({ engagementId: 'e1', defaultAmountMinor: 45000, currency: 'ILS' });
    fireEvent.click(screen.getByRole('button', { name: 'common.cancel' }));
    expect(screen.queryByText('record-payment-dialog')).toBeNull();
  });
});
