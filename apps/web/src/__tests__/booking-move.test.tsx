// @vitest-environment jsdom
/**
 * Moving a booking (owner, 21 Dec 2026: Diary "Move", phase 2) and clients moving or cancelling
 * their own booking from My bookings (phase 3), up to the late-cancel time. EN + HE.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { renderInApp, setLanguage, setTenant } from './helpers/verticalHarness';
import { MoveBookingPanel } from '@/features/scheduling/components/diary/MoveBookingPanel';
import { ClientBookingChange } from '@/features/jobs/components/ClientBookingChange';
import { ChangeBookingError } from '@/features/scheduling/changeBookingService';

vi.mock('@/hooks/useTenant', async () => (await import('./helpers/fakeTenantState')).tenantHookMock());
vi.mock('@/hooks/useLanguage', async () => (await import('./helpers/fakeTenantState')).languageHookMock());
vi.mock('@/lib/supabase', () => ({ supabase: { from: vi.fn(), rpc: vi.fn(), functions: { invoke: vi.fn() } } }));
vi.mock('@/features/whats-new/useEarlyFeatures', () => ({ useIsReleased: () => () => false }));
vi.mock('@/features/scheduling/components/SlotPicker', () => ({
  SlotPicker: ({ onSelectSlot }: { onSelectSlot: (s: { starts_at: string; ends_at: string }) => void }) => (
    <button type="button" onClick={() => onSelectSlot({ starts_at: '2099-01-05T08:00:00.000Z', ends_at: '2099-01-05T09:00:00.000Z' })}>
      pick-slot
    </button>
  ),
}));
const svc = vi.hoisted(() => ({ move: vi.fn(), cancel: vi.fn() }));
vi.mock('@/features/scheduling/changeBookingService', async (orig) => {
  const real = await orig<typeof import('@/features/scheduling/changeBookingService')>();
  return { ...real, ChangeBookingService: { move: svc.move, cancel: svc.cancel, lateCancelHours: async () => 24 } };
});

const HOUR = 60 * 60 * 1000;
const booking = (hoursAhead: number) => ({
  engagementId: 'e1',
  startsAt: new Date(Date.now() + hoursAhead * HOUR).toISOString(),
  status: 'active',
  serviceName: 'Facial',
  offeringId: 'o1',
});

describe('Move a booking', () => {
  beforeEach(async () => {
    svc.move.mockReset();
    svc.cancel.mockReset();
    setTenant('beautician');
    await setLanguage('en');
  });

  it('the studio picks a free time and can email the client', async () => {
    svc.move.mockResolvedValue({ ok: true });
    const onMoved = vi.fn();
    renderInApp(<MoveBookingPanel subdomain="test" engagementId="e1" offeringId="o1" asStudio onMoved={onMoved} onCancel={() => {}} />);
    const confirm = screen.getByRole('button', { name: 'Move to this time' });
    expect(confirm).toBeDisabled();
    expect(screen.getByLabelText('Email the client the new time')).toBeChecked();
    fireEvent.click(screen.getByText('pick-slot'));
    fireEvent.click(confirm);
    await waitFor(() => expect(onMoved).toHaveBeenCalled());
    expect(svc.move).toHaveBeenCalledWith('e1', '2099-01-05T08:00:00.000Z', true, undefined);
  });

  it('says when the time was just taken', async () => {
    svc.move.mockRejectedValue(new ChangeBookingError('taken'));
    renderInApp(<MoveBookingPanel subdomain="test" engagementId="e1" offeringId="o1" asStudio={false} onMoved={() => {}} onCancel={() => {}} />);
    expect(screen.queryByLabelText('Email the client the new time')).toBeNull();
    fireEvent.click(screen.getByText('pick-slot'));
    fireEvent.click(screen.getByRole('button', { name: 'Move to this time' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('That time has just been taken');
  });
});

describe('A client changes their own booking', () => {
  beforeEach(async () => {
    svc.move.mockReset();
    svc.cancel.mockReset();
    setTenant('beautician');
    await setLanguage('en');
  });

  it('before the late-cancel time: change the time or cancel, with one confirm', async () => {
    svc.cancel.mockResolvedValue({ ok: true });
    renderInApp(<ClientBookingChange booking={booking(48)} subdomain="test" lateCancelHours={24} />);
    fireEvent.click(screen.getByRole('button', { name: 'Change the time' }));
    expect(screen.getByText('pick-slot')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Keep the current time' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel booking' }));
    expect(screen.getByText(/Any payment stays as it is/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Yes, cancel it' }));
    expect(await screen.findByText(/Your booking is cancelled/)).toBeTruthy();
    expect(svc.cancel).toHaveBeenCalledWith('e1', null);
  });

  it('inside the late-cancel time: a note to contact the studio, no buttons', () => {
    renderInApp(<ClientBookingChange booking={booking(5)} subdomain="test" lateCancelHours={24} />);
    expect(screen.getByTestId('booking-too-late')).toHaveTextContent('less than 24 hours to go');
    expect(screen.queryByRole('button', { name: 'Cancel booking' })).toBeNull();
  });

  it('nothing for a past booking', () => {
    renderInApp(<ClientBookingChange booking={booking(-5)} subdomain="test" lateCancelHours={24} />);
    expect(screen.queryByTestId('booking-change')).toBeNull();
    expect(screen.queryByTestId('booking-too-late')).toBeNull();
  });

  it('has Hebrew text', async () => {
    await setLanguage('he');
    renderInApp(<ClientBookingChange booking={booking(48)} subdomain="test" lateCancelHours={24} />);
    expect(screen.getByRole('button', { name: 'שינוי מועד' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'ביטול התור' })).toBeTruthy();
  });
});
