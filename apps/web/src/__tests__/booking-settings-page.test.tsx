// @vitest-environment jsdom
/** Booking settings (plan phase 2): hours only with time slots, days off and Google always. EN + HE. */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen } from '@testing-library/react';
import BookingSettingsPage from '@/pages/BookingSettingsPage';
import { renderInApp, setLanguage, setTenant } from './helpers/verticalHarness';
import { useTenant } from '@/hooks/useTenant';

vi.mock('@/hooks/useTenant', async () => (await import('./helpers/fakeTenantState')).tenantHookMock());
vi.mock('@/hooks/useLanguage', async () => (await import('./helpers/fakeTenantState')).languageHookMock());
vi.mock('@/lib/supabase', () => ({ supabase: { from: vi.fn(), rpc: vi.fn(), functions: { invoke: vi.fn() } } }));
vi.mock('@/hooks/useFeatureGate', () => ({ useFeatureGate: () => ({ hasFeature: () => true, isLoading: false }) }));
vi.mock('@/features/scheduling/components/GoogleCalendarSettings', () => ({ GoogleCalendarSettings: () => <p>google-card</p> }));
vi.mock('@/features/scheduling/components/BookingHoursSection', () => ({ BookingHoursSection: () => <p>hours-card</p> }));
vi.mock('@/features/scheduling/service', () => ({
  ScheduleService: { listUpcomingBlocks: async () => [], createBlock: vi.fn(), deleteBlock: vi.fn() },
}));

describe('Booking settings', () => {
  beforeEach(async () => {
    await setLanguage('en');
  });

  it('time-slot studios get hours, days off and Google', async () => {
    setTenant('beautician');
    renderInApp(<BookingSettingsPage />, { path: '/admin/bookings/diary/settings' });
    expect(await screen.findByRole('heading', { name: 'Booking settings' })).toBeTruthy();
    expect(screen.getByText('hours-card')).toBeTruthy();
    expect(screen.getByText('google-card')).toBeTruthy();
    expect(await screen.findByText('No blocked times yet.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Back to the Diary' })).toHaveAttribute('href', '/admin/bookings/diary');
  });

  it('studios that only take requests get no hours', async () => {
    setTenant('photographer');
    const tenant = useTenant() as unknown as { profile: Record<string, unknown> };
    tenant.profile = { ...tenant.profile, clientBooking: false };
    renderInApp(<BookingSettingsPage />, { path: '/admin/bookings/diary/settings' });
    await screen.findByRole('heading', { name: 'Booking settings' });
    expect(screen.queryByText('hours-card')).toBeNull();
  });

  it('studios with Projects and Appointments get hours, since each package chooses (22 Dec 2026)', async () => {
    setTenant('photographer');
    renderInApp(<BookingSettingsPage />, { path: '/admin/bookings/diary/settings' });
    await screen.findByRole('heading', { name: 'Booking settings' });
    expect(screen.getByText('hours-card')).toBeTruthy();
  });

  it('has Hebrew text', async () => {
    await setLanguage('he');
    setTenant('beautician');
    renderInApp(<BookingSettingsPage />, { path: '/admin/bookings/diary/settings' });
    expect(await screen.findByRole('heading', { name: 'הגדרות הזמנות' })).toBeTruthy();
  });
});
