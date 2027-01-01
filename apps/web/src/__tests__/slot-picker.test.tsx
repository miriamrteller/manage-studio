// @vitest-environment jsdom
/**
 * Pick a day, pick a time (Diary and bookings plan, phase 1, 21 Dec 2026). Two weeks in one
 * call, each day with how many times are free, the first free day picked, big time buttons,
 * and the first free day further on when these two weeks are full. EN + HE.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useLayoutEffect, useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { I18nextProvider } from 'react-i18next';
import i18n from '@/i18n/i18n';
import { addStudioDays, studioDate } from '@shared/studioTime';
import { SlotPicker } from '@/features/scheduling/components/SlotPicker';

const svc = vi.hoisted(() => ({ getAvailableSlots: vi.fn() }));
vi.mock('@/features/scheduling/bookingService', () => ({ BookingService: svc }));

/** 10:00 and 11:00 Israel time (winter, UTC+2) on a day. */
function slotsOn(day: string) {
  return [
    { starts_at: `${day}T08:00:00.000Z`, ends_at: `${day}T09:00:00.000Z` },
    { starts_at: `${day}T09:00:00.000Z`, ends_at: `${day}T10:00:00.000Z` },
  ];
}

function renderPicker(onSelect = vi.fn()) {
  render(
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <SlotPicker subdomain="velvet" offeringId="o-1" selectedSlot={null} onSelectSlot={onSelect} />
      </QueryClientProvider>
    </I18nextProvider>,
  );
  return onSelect;
}

const today = studioDate();
// A winter day two days ahead (the tests' times assume UTC+2 only for the label check).
const day2 = addStudioDays(today, 2);

describe('SlotPicker', () => {
  beforeEach(async () => {
    svc.getAvailableSlots.mockReset();
    await i18n.changeLanguage('en');
  });

  it('asks for two weeks in one call and picks the first free day', async () => {
    svc.getAvailableSlots.mockResolvedValue(slotsOn(day2));
    const onSelect = renderPicker();
    const times = await screen.findAllByRole('button', { name: /^\d\d:\d\d$/ });
    expect(times).toHaveLength(2);
    expect(svc.getAvailableSlots).toHaveBeenCalledTimes(1);
    expect(svc.getAvailableSlots).toHaveBeenCalledWith('velvet', 'o-1', {
      startDate: today,
      endDate: addStudioDays(today, 13),
    });
    // 14 day buttons; only the day with times can be pressed.
    const days = screen.getAllByRole('button', { pressed: false }).filter((b) => b.closest('ul')?.getAttribute('aria-label') === 'Pick a day');
    expect(days.length).toBe(13);
    expect(screen.getByRole('button', { pressed: true, name: /2 free/ })).toBeTruthy();
    fireEvent.click(times[0]);
    expect(onSelect).toHaveBeenCalledWith(slotsOn(day2)[0]);
  });

  it('offers the first free day further on when these two weeks are full', async () => {
    const later = addStudioDays(today, 20);
    svc.getAvailableSlots.mockImplementation(async (_s: string, _o: string, range: { endDate: string }) =>
      range.endDate === addStudioDays(today, 13) ? [] : slotsOn(later),
    );
    renderPicker();
    expect(await screen.findByText('No free times on these days.')).toBeTruthy();
    fireEvent.click(await screen.findByRole('button', { name: /First free day/ }));
    await waitFor(() => expect(screen.getAllByRole('button', { name: /^\d\d:\d\d$/ })).toHaveLength(2));
  });

  it('the row of days is reached by the keyboard even when every day in it is full', async () => {
    svc.getAvailableSlots.mockResolvedValue([]);
    renderPicker();
    await screen.findByText('There are no free times in the next two months.');
    const row = screen.getAllByRole('region', { name: 'Pick a day' }).find((r) => r.tabIndex === 0);
    expect(row).toBeTruthy();
    expect(row!.querySelector('ul[aria-label="Pick a day"]')).toBeTruthy();
    expect(row!.className).toMatch(/overflow-x-auto/);
  });

  it('says so when nothing is free for two months', async () => {
    svc.getAvailableSlots.mockResolvedValue([]);
    renderPicker();
    expect(await screen.findByText('There are no free times in the next two months.')).toBeTruthy();
  });

  it('has Hebrew text', async () => {
    await i18n.changeLanguage('he');
    svc.getAvailableSlots.mockResolvedValue(slotsOn(day2));
    renderPicker();
    expect(await screen.findByRole('heading', { name: 'בחרו יום' })).toBeTruthy();
    expect(await screen.findByRole('heading', { name: /^בחרו שעה ב/ })).toBeTruthy();
    expect(screen.getByRole('button', { pressed: true, name: /2 פנויים/ })).toBeTruthy();
  });
});

/**
 * 24 Dec 2026: the picker reset its two weeks and day from an effect on "service changed".
 * Effects run after the screen is drawn, so a tap in between was wiped (the same bug as the
 * booking page's picked time). Here the tap lands in that moment, every time.
 */
describe('SlotPicker keeps a tap made as it appears', () => {
  beforeEach(async () => {
    svc.getAvailableSlots.mockReset();
    // Free times in every two weeks, so it never looks further ahead.
    svc.getAvailableSlots.mockImplementation(async (_s: string, _o: string, range: { startDate: string }) =>
      slotsOn(range.startDate),
    );
    await i18n.changeLanguage('en');
  });

  function TapsLaterAtOnce({ offeringId }: { offeringId: string }) {
    useLayoutEffect(() => {
      const later = Array.from(document.querySelectorAll('button')).find((b) => b.textContent === 'Later days');
      later?.click();
    }, []);
    return <SlotPicker subdomain="velvet" offeringId={offeringId} selectedSlot={null} onSelectSlot={vi.fn()} />;
  }

  function Harness() {
    const [offeringId, setOfferingId] = useState('o-1');
    return (
      <I18nextProvider i18n={i18n}>
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <button type="button" onClick={() => setOfferingId('o-2')}>other service</button>
          <TapsLaterAtOnce offeringId={offeringId} />
        </QueryClientProvider>
      </I18nextProvider>
    );
  }

  it('"Later days" tapped before the page settles stays on the later two weeks', async () => {
    render(<Harness />);
    const later = addStudioDays(today, 14);
    await waitFor(() =>
      expect(svc.getAvailableSlots).toHaveBeenLastCalledWith('velvet', 'o-1', expect.objectContaining({ startDate: later })),
    );
    await new Promise((r) => setTimeout(r, 20));
    expect(svc.getAvailableSlots).toHaveBeenLastCalledWith('velvet', 'o-1', expect.objectContaining({ startDate: later }));
  });

  it('another service still starts again from today', async () => {
    render(<Harness />);
    await waitFor(() => expect(svc.getAvailableSlots).toHaveBeenCalled());
    fireEvent.click(screen.getByRole('button', { name: 'other service' }));
    await waitFor(() =>
      expect(svc.getAvailableSlots).toHaveBeenLastCalledWith('velvet', 'o-2', expect.objectContaining({ startDate: today })),
    );
  });
});
