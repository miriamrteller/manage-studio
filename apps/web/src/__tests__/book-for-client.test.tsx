import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const svc = vi.hoisted(() => ({
  createHold: vi.fn(),
  prepareCheckout: vi.fn(),
  listBookableOfferings: vi.fn(),
}));
// The month calendar path (before "Pick a day, pick a time" reaches the studio).
vi.mock('@/features/whats-new/useEarlyFeatures', () => ({ useIsReleased: () => () => false }));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'en' } }),
}));
vi.mock('@/hooks/useTenant', () => ({ useTenant: () => ({ id: 't-1', subdomain: 'velvet' }) }));
vi.mock('@/features/scheduling/bookingService', () => ({ BookingService: svc }));
vi.mock('@/features/scheduling/components/BookingCalendar', () => ({
  BookingCalendar: ({ onSelectSlot }: { onSelectSlot: (s: { starts_at: string; ends_at: string }) => void }) => (
    <button type="button" onClick={() => onSelectSlot({ starts_at: '2030-01-02T08:00:00Z', ends_at: '2030-01-02T09:00:00Z' })}>
      slot
    </button>
  ),
}));
vi.mock('@/lib/supabase', () => {
  const q = {
    select: () => q,
    eq: () => q,
    not: () => q,
    order: () => Promise.resolve({ data: [{ name: 'Dana Thornby', email: 'dana@example.test', emergency_contact_phone: null, contact_preferences: [{ whatsapp_number: '050-0000000' }] }], error: null }),
  };
  return { supabase: { from: () => q } };
});

import { ClientSourceService } from '@/features/client-sources/clientSourceService';
import { BookForClientPanel } from '@/features/scheduling/components/BookForClientPanel';
import { queryKeys } from '@/lib/queryKeys';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
});

beforeEach(() => {
  vi.clearAllMocks();
  svc.listBookableOfferings.mockResolvedValue([{ id: 'o-1', name: 'Facial', duration_mins: 60, price_minor: 20000, currency: 'ILS' }]);
  svc.createHold.mockResolvedValue({ hold_id: 'h-1', expires_at: '2030-01-01T00:00:00Z' });
  svc.prepareCheckout.mockResolvedValue({ engagement_id: 'e-1', hold_id: 'h-1', token: 'x', redirect_path: '/enrol/pay/e-1?t=x' });
});

describe('Diary: Book for a client', () => {
  it('a known client fills in, the only service is picked, and one button books', async () => {
    const onBooked = vi.fn();
    render(
      <QueryClientProvider client={new QueryClient()}>
        <BookForClientPanel onBooked={onBooked} />
      </QueryClientProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'scheduling.diary.book_for_client' }));
    await waitFor(() => expect(svc.listBookableOfferings).toHaveBeenCalledWith('velvet'));
    expect(screen.queryByLabelText('scheduling.appointments.service')).toBeNull();

    // Wait for the client list, then pick the known name.
    await waitFor(() => expect(document.querySelector('datalist option')).not.toBeNull());
    fireEvent.change(screen.getByLabelText('scheduling.book.name'), { target: { value: 'Dana Thornby' } });
    expect((screen.getByLabelText('scheduling.book.email') as HTMLInputElement).value).toBe('dana@example.test');
    expect((screen.getByLabelText('scheduling.book.phone') as HTMLInputElement).value).toBe('050-0000000');

    fireEvent.click(await screen.findByRole('button', { name: 'slot' }));
    fireEvent.click(screen.getByRole('button', { name: 'scheduling.diary.book_at' }));

    await waitFor(() => expect(onBooked).toHaveBeenCalledOnce());
    expect(svc.createHold).toHaveBeenCalledWith(
      expect.objectContaining({ subdomain: 'velvet', offeringId: 'o-1', clientEmail: 'dana@example.test' }),
    );
    expect(svc.prepareCheckout).toHaveBeenCalledWith(expect.objectContaining({ holdId: 'h-1' }));
    expect(screen.getByRole('status').textContent).toContain('scheduling.diary.booked_for_client');
    expect(screen.getByRole('button', { name: 'scheduling.diary.copy_pay_link' })).toBeTruthy();
  });

  // A time the booking page no longer offers is refused by the server (1 Jan 2027): the admin is
  // told in words that are true whatever the reason, the times are read again, and the typing stays.
  it('a refused time asks for another, reads the times again, and keeps what was typed', async () => {
    svc.createHold.mockRejectedValueOnce({ message: 'slot no longer available' });
    const client = new QueryClient();
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    render(
      <QueryClientProvider client={client}>
        <BookForClientPanel onBooked={() => {}} />
      </QueryClientProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'scheduling.diary.book_for_client' }));
    fireEvent.change(screen.getByLabelText('scheduling.book.name'), { target: { value: 'New Person' } });
    fireEvent.change(screen.getByLabelText('scheduling.book.email'), { target: { value: 'new@example.test' } });
    fireEvent.click(await screen.findByRole('button', { name: 'slot' }));
    fireEvent.click(screen.getByRole('button', { name: 'scheduling.diary.book_at' }));
    expect(await screen.findByText('errors.server.slot_unavailable')).toBeTruthy();
    expect(invalidate).toHaveBeenCalledWith({ queryKey: queryKeys.availableSlots() });
    expect(svc.prepareCheckout).not.toHaveBeenCalled();
    expect((screen.getByLabelText('scheduling.book.email') as HTMLInputElement).value).toBe('new@example.test');
    // Another time goes through.
    fireEvent.click(screen.getByRole('button', { name: 'slot' }));
    fireEvent.click(screen.getByRole('button', { name: 'scheduling.diary.book_at' }));
    await screen.findByText('scheduling.diary.booked_for_client');
  });

  // "new client form is missing where it came from" (owner, 29 Dec 2026).
  describe('where they came from', () => {
    const answer = { came_from_channel: 'phone', came_from_source_id: null, referred_by_person_id: null, referred_by_name: 'Rena' };
    async function book() {
      render(
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <BookForClientPanel onBooked={() => {}} />
        </QueryClientProvider>,
      );
      fireEvent.click(screen.getByRole('button', { name: 'scheduling.diary.book_for_client' }));
      fireEvent.change(screen.getByLabelText('scheduling.book.name'), { target: { value: 'New Person' } });
      fireEvent.change(screen.getByLabelText('scheduling.book.email'), { target: { value: 'new@example.test' } });
      fireEvent.change(screen.getByLabelText('client_sources.from_label'), { target: { value: 'c:phone' } });
      fireEvent.change(screen.getByLabelText('client_sources.who_label'), { target: { value: 'Rena' } });
      fireEvent.click(await screen.findByRole('button', { name: 'slot' }));
      fireEvent.click(screen.getByRole('button', { name: 'scheduling.diary.book_at' }));
      await screen.findByText('scheduling.diary.booked_for_client');
    }

    it('is saved on the client the booking is for', async () => {
      const fill = vi.spyOn(ClientSourceService, 'fillForBooking').mockResolvedValue();
      await book();
      expect(fill).toHaveBeenCalledWith('e-1', answer);
      expect(screen.queryByRole('alert')).toBeNull();
    });

    it("if it can't be saved: the booking stands, it says so, and Try again saves it", async () => {
      const fill = vi.spyOn(ClientSourceService, 'fillForBooking').mockRejectedValueOnce(new Error('offline')).mockResolvedValue();
      await book();
      expect(screen.getByRole('alert').textContent).toContain('client_sources.booked_not_saved');
      fireEvent.click(screen.getByRole('button', { name: 'common.try_again' }));
      await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
      expect(fill).toHaveBeenCalledTimes(2);
      expect(fill).toHaveBeenLastCalledWith('e-1', answer);
      expect(svc.createHold).toHaveBeenCalledTimes(1);
    });
  });
});
