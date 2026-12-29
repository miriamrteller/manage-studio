/**
 * Every action where people look for it, for a business that books appointments (owner, 29 Dec
 * 2026; see actionsEverywhere.test.tsx). The real screens on the example beauty studio, in English
 * and Hebrew: a booking waiting for payment, New booking from the client's page, and Home.
 * Run: pnpm -C apps/web test actionsEverywhere
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';

vi.mock('./seed', async () => import('./appointments/seed'));
vi.mock('@/lib/supabase', async () => import('./supabase'));
vi.mock('@/hooks/useTenant', async () => (await import('../__tests__/helpers/fakeTenantState')).tenantHookMock());
vi.mock('@/hooks/useLanguage', async () => (await import('../__tests__/helpers/fakeTenantState')).languageHookMock());
vi.mock('@/features/whats-new/useEarlyFeatures', () => ({ useIsReleased: () => () => true, useEarlyFeatures: () => ({ early: true, switchOn: true, isLoading: false }) }));
vi.mock('@/features/scheduling/hooks/useIsNarrowViewport', () => ({ useIsNarrowViewport: () => false }));

import { demoClient, signInAs } from './demoClient';
import type { Row } from './fakeSupabase';
import i18n from '@/i18n/i18n';
import { renderInApp, setLanguage, setTenant } from '../__tests__/helpers/verticalHarness';
import { studioDate } from '@shared/studioTime';
import AdminAppointmentsPage from '@/pages/AdminAppointmentsPage';
import { PersonBookings } from '@/features/students/components/PersonBookings';
import { AppointmentsService } from '@/features/scheduling/appointmentsService';
import { ComingUp } from '@/features/admin-dashboard/components/ComingUp';
import { QuickActionsRow } from '@/features/admin-dashboard/components/QuickActionsRow';

const db = () => demoClient.db as Record<string, Row[]>;
const t = (key: string, o?: Record<string, unknown>) => i18n.t(key, o);
const DIARY = '/admin/bookings/diary';

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  // jsdom has no dialogs of its own.
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; };
  demoClient.pace = 0;
  signInAs('admin');
  setTenant('beautician', db().tenants[0]);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const waiting = () => {
  const booking = db().engagements.find((e) => e.status === 'pending_payment' && Date.parse(String(e.booked_starts_at)) > Date.now())!;
  return { booking, client: db().people.find((p) => p.id === booking.person_id)!, service: db().offerings.find((o) => o.id === booking.offering_id)! };
};

describe.each(['en', 'he'] as const)('appointments: actions where people look for them, in %s', (language) => {
  beforeEach(() => setLanguage(language));

  it('a booking waiting for payment: Ask for a payment starts on this booking and its price', async () => {
    const { booking, client, service } = waiting();
    renderInApp(<AdminAppointmentsPage />, {
      path: DIARY,
      initialEntry: { pathname: DIARY, search: `?day=${studioDate(new Date(String(booking.booked_starts_at)))}&open=appt-${booking.id}` },
    });
    const box = within(await screen.findByTestId('booking-client', {}, { timeout: 5000 }));
    expect(box.getByRole('link', { name: String(client.name) })).toHaveAttribute('href', `/admin/people/${client.id}`);
    // An appointment is not a project: nothing to open.
    expect(box.queryByRole('link', { name: t('scheduling.diary2.open_project') })).toBeNull();
    fireEvent.click(box.getByRole('button', { name: t('ask_payment.button') }));
    const dialog = within(await screen.findByRole('dialog'));
    await waitFor(() => expect(dialog.getByRole('radio', { checked: true })).toHaveTextContent(String(service.name)));
  });

  it("the client's page: a booking opens in the Diary, and New booking starts with the client filled in", async () => {
    const { booking, client } = waiting();
    const rows = await AppointmentsService.list({ id: db().tenants[0].id } as never, String(client.id));
    renderInApp(
      <PersonBookings bookings={rows} failed={false} client={{ name: String(client.name), email: String(client.email), phone: '052-000-0000' }} />,
      { path: '/admin/people/x', extraRoutes: { [DIARY]: <AdminAppointmentsPage /> } },
    );
    const links = screen.getAllByRole('link').map((a) => a.getAttribute('href'));
    expect(links).toContain(`${DIARY}?day=${studioDate(new Date(String(booking.booked_starts_at)))}&open=appt-${booking.id}`);
    // Something half typed for someone else must not take this client's place.
    fireEvent.click(screen.getByRole('button', { name: t('pages.people.book_button') }));
    expect(await screen.findByLabelText(t('scheduling.book.name'))).toHaveValue(String(client.name));
    expect(screen.getByLabelText(t('scheduling.book.email'))).toHaveValue(String(client.email));
    expect(screen.getByLabelText(t('scheduling.book.phone'))).toHaveValue('052-000-0000');
  });

  it('Home: what is coming up opens in the Diary, and Record a payment opens right there', async () => {
    renderInApp(<><QuickActionsRow /><ComingUp /></>, { path: '/admin' });
    const lines = await waitFor(() => {
      const found = screen.getAllByRole('link').filter((a) => /open=appt-/.test(a.getAttribute('href') ?? ''));
      expect(found.length).toBeGreaterThan(0);
      return found;
    });
    expect(lines[0].getAttribute('href')).toMatch(/^\/admin\/bookings\/diary\?day=\d{4}-\d{2}-\d{2}&open=appt-/);
    fireEvent.click(screen.getByRole('button', { name: t('pages.admin.overview.record_payment') }));
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(screen.getByTestId('location')).toHaveTextContent('/admin');
  });
});
