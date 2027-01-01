// @vitest-environment jsdom
/**
 * Moving a booking offers the times as if that booking weren't there (1 Jan 2027: with "Keep the
 * times next to each booking free" on, a booking closes its own neighbours, so the Book page's
 * times would never offer the time right next to it). The move picker asks change-booking, which
 * checks who is moving, instead of the public get-available-slots.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { renderInApp, setLanguage, setTenant } from './helpers/verticalHarness';
import { MoveBookingPanel } from '@/features/scheduling/components/diary/MoveBookingPanel';
import { supabase } from '@/lib/supabase';

vi.mock('@/hooks/useTenant', async () => (await import('./helpers/fakeTenantState')).tenantHookMock());
vi.mock('@/hooks/useLanguage', async () => (await import('./helpers/fakeTenantState')).languageHookMock());
vi.mock('@/lib/supabase', () => ({ supabase: { from: vi.fn(), rpc: vi.fn(), functions: { invoke: vi.fn() } } }));
vi.mock('@/features/whats-new/useEarlyFeatures', () => ({ useIsReleased: () => () => false }));

const invoke = vi.mocked(supabase.functions.invoke);

/** A time on the first day the picker shows (today, Israel time), well after now. */
function laterToday(): { starts_at: string; ends_at: string } {
  const start = new Date(Date.now() + 60 * 60 * 1000);
  start.setUTCSeconds(0, 0);
  return { starts_at: start.toISOString(), ends_at: new Date(start.getTime() + 15 * 60 * 1000).toISOString() };
}

describe('Moving a booking next to itself', () => {
  beforeEach(async () => {
    invoke.mockReset();
    setTenant('beautician');
    await setLanguage('en');
  });

  it('asks change-booking for the times this booking can move to, with its own link', async () => {
    invoke.mockResolvedValue({ data: { slots: [laterToday()] }, error: null } as never);
    renderInApp(
      <MoveBookingPanel subdomain="test" engagementId="e1" offeringId="o1" asStudio={false} token="tok" onMoved={() => {}} onCancel={() => {}} />,
    );
    await waitFor(() => expect(invoke).toHaveBeenCalled());
    const [name, options] = invoke.mock.calls[0] as [string, { body: Record<string, unknown>; headers?: Record<string, string> }];
    expect(name).toBe('change-booking');
    expect(options.body).toMatchObject({ action: 'times', engagement_id: 'e1' });
    expect(options.body.start_date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(options.headers).toEqual({ Authorization: 'WaiverToken tok' });
    expect(invoke.mock.calls.some(([fn]) => fn === 'get-available-slots')).toBe(false);
  });

  it('a refused ask (too late to change) offers no times', async () => {
    invoke.mockResolvedValue({ data: { error: 'too_late' }, error: null } as never);
    renderInApp(<MoveBookingPanel subdomain="test" engagementId="e1" offeringId="o1" asStudio={false} onMoved={() => {}} onCancel={() => {}} />);
    expect(await screen.findByText('Something went wrong while checking open times. Please try again.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Move to this time' })).toBeDisabled();
  });

  it('a failed read says so and can be tried again', async () => {
    invoke.mockResolvedValueOnce({ data: null, error: new Error('down') } as never);
    renderInApp(<MoveBookingPanel subdomain="test" engagementId="e1" offeringId="o1" asStudio onMoved={() => {}} onCancel={() => {}} />);
    const again = await screen.findByRole('button', { name: 'Try again' });
    invoke.mockResolvedValue({ data: { slots: [] }, error: null } as never);
    const before = invoke.mock.calls.length;
    fireEvent.click(again);
    await waitFor(() => expect(invoke.mock.calls.length).toBeGreaterThan(before));
    expect(invoke.mock.calls.every(([fn]) => fn === 'change-booking')).toBe(true);
  });
});
