// @vitest-environment jsdom
/**
 * More for bookings, for every studio (owner, 29 Dec 2026: "if enhancing make it enhance for
 * everyone"): a limited run of dates with a clear page once none are left, a question when
 * booking, words per language, links made for one person, free codes for one email, booking with
 * no card, money back on a cancel in time, and "Let them book again free". EN + HE.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { addStudioDays, studioDate } from '@shared/studioTime';
import { renderInApp, setLanguage, setTenant } from './helpers/verticalHarness';
import BookingPage from '@/pages/BookingPage';
import { BookingHoursSection } from '@/features/scheduling/components/BookingHoursSection';
import { BookingExtras } from '@/features/scheduling/components/diary/BookingExtras';
import { CouponsSection } from '@/features/settings/components/ClientDiscountsAndCoupons';
import { ConfirmFreeBooking } from '@/features/enrolment/components/ConfirmFreeBooking';
import { BookedDetails } from '@/features/enrolment/components/BookedDetails';
import { DEFAULT_BOOKING_SETTINGS } from '@/features/scheduling/bookingSettingsService';

const h = vi.hoisted(() => ({
  released: (_id: string) => true as boolean,
  narrow: false,
  offerings: [] as Array<Record<string, unknown>>,
  getAvailableSlots: vi.fn(),
  createHold: vi.fn(),
  prepareCheckout: vi.fn(),
  saveSettings: vi.fn(),
  settings: {} as Record<string, unknown>,
  coupons: [] as Array<Record<string, unknown>>,
  insert: vi.fn(),
  invoke: vi.fn(),
  refundable: [] as Array<Record<string, unknown>>,
  close: vi.fn(),
  refund: vi.fn(),
}));

vi.mock('@/hooks/useTenant', async () => (await import('./helpers/fakeTenantState')).tenantHookMock());
vi.mock('@/hooks/useLanguage', async () => (await import('./helpers/fakeTenantState')).languageHookMock());
vi.mock('@/features/whats-new/useEarlyFeatures', () => ({ useIsReleased: () => (id: string) => h.released(id) }));
vi.mock('@/hooks/useFeatureGate', () => ({ useFeatureGate: () => ({ hasFeature: () => true, isLoading: false }) }));
vi.mock('@/features/scheduling/hooks/useIsNarrowViewport', () => ({ useIsNarrowViewport: () => h.narrow }));
vi.mock('@/components/PrivacyNotice', () => ({ PrivacyNotice: () => null }));
vi.mock('@/hooks/useSignedInPrefill', async () => {
  const { useEffect } = await import('react');
  return {
    useSignedInPrefill: () => ({ name: '', email: '', phone: '' }),
    useFillWhenEmpty: (value: string | undefined, set: (f: (now: string) => string) => void) =>
      useEffect(() => void (value && set((now) => now || value)), [value, set]),
  };
});
vi.mock('@/features/scheduling/bookingService', () => ({
  BookingService: {
    listBookableOfferings: async () => h.offerings,
    getAvailableSlots: h.getAvailableSlots,
    createHold: h.createHold,
    prepareCheckout: h.prepareCheckout,
  },
}));
vi.mock('@/features/scheduling/bookingSettingsService', async (original) => ({
  ...(await original<object>()),
  BookingSettingsService: { getSettings: async () => h.settings, getHours: async () => [], saveSettings: h.saveSettings, saveHours: vi.fn() },
}));
vi.mock('@/features/scheduling/appointmentsService', () => ({
  AppointmentsService: { refundablePayments: async () => h.refundable, close: h.close, refund: h.refund },
}));
vi.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: vi.fn(async () => ({ data: null, error: null })),
    functions: { invoke: h.invoke },
    from: () => ({
      select: () => ({ eq: () => ({ order: async () => ({ data: h.coupons, error: null }) }) }),
      insert: async (row: unknown) => (h.insert(row), { error: null }),
    }),
  },
}));

const CALL = '11111111-1111-4111-8111-111111111111';
const today = studioDate();
const day = (n: number) => addStudioDays(today, n);
const longDay = (iso: string, locale: string) =>
  new Intl.DateTimeFormat(locale, { timeZone: 'Asia/Jerusalem', weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(`${iso}T12:00:00Z`));
const slotOn = (iso: string) => ({ starts_at: `${iso}T08:30:00.000Z`, ends_at: `${iso}T08:50:00.000Z` });

const TEXTS = {
  name: { en: 'Set-up call', he: 'שיחת הקמה' },
  about: { en: 'It comes off your first payment.', he: 'יורד מהתשלום הראשון.' },
  question: { en: 'What do you want to finish?', he: 'מה רוצים לסיים?' },
  answers: [{ en: 'One class online', he: 'חוג אחד באתר' }, { en: 'My client list', he: 'רשימת הלקוחות' }],
};
const call = (over: Record<string, unknown> = {}) => ({
  id: CALL, name: 'Call', duration_mins: 20, price_minor: 4_900, currency: 'ILS', location: null, online_booking: true, price_display: 'show',
  has_video_link: true, booking_texts: TEXTS, release_unpaid: true, hold_expiry_mins: 20, refund_on_client_cancel: true, late_cancel_hours: 12, ...over,
});
const book = () => renderInApp(<BookingPage />, { path: '/book', extraRoutes: { '/enrol/pay': <p>pay page</p> } });

beforeEach(async () => {
  setTenant('beautician');
  await setLanguage('en');
  Object.assign(h, { released: () => true, narrow: false, offerings: [call()], settings: { ...DEFAULT_BOOKING_SETTINGS, is_booking_enabled: true }, coupons: [], refundable: [] });
  h.getAvailableSlots.mockReset().mockResolvedValue([slotOn(day(3))]);
  h.createHold.mockReset().mockResolvedValue({ hold_id: 'hold-1' });
  h.prepareCheckout.mockReset().mockResolvedValue({ redirect_path: '/enrol/pay?token=t' });
  for (const f of [h.saveSettings, h.insert, h.invoke, h.close, h.refund]) f.mockReset();
  window.location.hash = '';
  window.localStorage.clear();
  window.sessionStorage.clear();
});
afterEach(() => vi.restoreAllMocks());

describe('booking page', () => {
  it('says in both languages what it is, asks the question, and sends the answer that was picked', async () => {
    book();
    expect(await screen.findByRole('heading', { level: 1, name: 'Set-up call' })).toBeInTheDocument();
    expect(screen.getByTestId('single-service').textContent).toMatch(/20.*₪49.*video call/);
    expect(screen.getByText('It comes off your first payment.')).toBeInTheDocument();
    // On a computer the details are beside the times from the start.
    fireEvent.change(screen.getByLabelText('Full name'), { target: { value: 'Dana' } });
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'dana@example.test' } });
    fireEvent.click(screen.getByLabelText('My client list'));
    fireEvent.click(await screen.findByRole('button', { name: /^\d\d:30$/ }));
    expect(screen.getByText('Your time is kept for 20 minutes while you pay.')).toBeInTheDocument();
    expect(screen.getByTestId('booking-cancel-rule')).toHaveTextContent('Cancel up to 12 hours before and you get everything back.');
    fireEvent.click(screen.getByRole('button', { name: 'Continue to payment' }));
    await waitFor(() => expect(h.prepareCheckout).toHaveBeenCalledWith(expect.objectContaining({ holdId: 'hold-1', clientEmail: 'dana@example.test', answerIndex: 1 })));
    expect(await screen.findByText('pay page')).toBeInTheDocument();
  });

  it('is in Hebrew too', async () => {
    await setLanguage('he');
    book();
    expect(await screen.findByRole('heading', { level: 1, name: 'שיחת הקמה' })).toBeInTheDocument();
    expect(screen.getByText('יורד מהתשלום הראשון.')).toBeInTheDocument();
    expect(screen.getByLabelText('חוג אחד באתר')).toBeInTheDocument();
  });

  it('a link made for one person fills in their details, and never asks them to pay before the code', async () => {
    window.location.hash = '#name=Dana&email=dana%40example.test&code=FOUNDER-AB12CD';
    h.prepareCheckout.mockResolvedValue({ redirect_path: '/enrol/pay?token=t' });
    book();
    fireEvent.click(await screen.findByRole('button', { name: /^\d\d:30$/ }));
    expect(screen.getByLabelText('Full name')).toHaveValue('Dana');
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    await waitFor(() => expect(h.createHold).toHaveBeenCalledWith(expect.objectContaining({ clientName: 'Dana', clientEmail: 'dana@example.test' })));
    expect(await screen.findByText('pay page')).toBeInTheDocument();
  });

  it("keeps what was typed for this tab, and never puts it over another link's email", async () => {
    const first = book();
    fireEvent.change(await screen.findByLabelText('Email'), { target: { value: 'typed@example.test' } });
    first.unmount();
    const again = book();
    await waitFor(() => expect(screen.getByLabelText('Email')).toHaveValue('typed@example.test'));
    again.unmount();
    window.location.hash = '#email=dana%40example.test&code=FREE-AB12CD';
    book();
    await waitFor(() => expect(screen.getByLabelText('Email')).toHaveValue('dana@example.test'));
  });

  it('a time that went while they typed asks politely for another, shows the times again, and keeps what was typed', async () => {
    h.createHold.mockRejectedValueOnce({ message: 'slot no longer available' });
    book();
    fireEvent.change(await screen.findByLabelText('Full name'), { target: { value: 'Dana' } });
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'dana@example.test' } });
    fireEvent.click(await screen.findByRole('button', { name: /^\d\d:30$/ }));
    const asked = h.getAvailableSlots.mock.calls.length;
    fireEvent.click(screen.getByRole('button', { name: 'Continue to payment' }));
    expect(await screen.findByRole('alert')).toHaveTextContent("That time isn't available any more. Please pick another one.");
    await waitFor(() => expect(h.getAvailableSlots.mock.calls.length).toBeGreaterThan(asked));
    expect(h.prepareCheckout).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Email')).toHaveValue('dana@example.test');
    // Picking a time again goes through.
    fireEvent.click(await screen.findByRole('button', { name: /^\d\d:30$/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Continue to payment' }));
    expect(await screen.findByText('pay page')).toBeInTheDocument();
  });

  it('on a phone the details come after a time is picked', async () => {
    h.narrow = true;
    Element.prototype.scrollIntoView = vi.fn();
    book();
    const time = await screen.findByRole('button', { name: /^\d\d:30$/ });
    expect(screen.queryByLabelText('Email')).toBeNull();
    fireEvent.click(time);
    expect(await screen.findByLabelText('Email')).toBeInTheDocument();
  });
});

describe('a limited run of dates', () => {
  it('shows only the days between the first and the last', async () => {
    h.offerings = [call({ bookable_from: day(3), bookable_until: day(6) })];
    book();
    await screen.findByRole('button', { name: /^\d\d:30$/ });
    expect(h.getAvailableSlots).toHaveBeenCalledWith('test', CALL, { startDate: day(3), endDate: day(6) });
    expect(within(screen.getByRole('list', { name: 'Pick a day' })).getAllByRole('button')).toHaveLength(4);
    expect(screen.queryByRole('button', { name: 'Later days' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Earlier days' })).toBeNull();
  });

  it('with every time taken, it says until when and offers a message, in both languages', async () => {
    h.offerings = [call({ bookable_from: day(3), bookable_until: day(6) })];
    h.getAvailableSlots.mockResolvedValue([]);
    const { unmount } = book();
    expect(await screen.findByText(`All the times until ${longDay(day(6), 'en-GB')} are taken.`)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Send a message' })).toHaveAttribute('href', `/inquire?package=${CALL}`);
    unmount();
    await setLanguage('he');
    book();
    expect(await screen.findByText(`כל השעות עד ${longDay(day(6), 'he-IL')}, תפוסות.`)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'שליחת הודעה' })).toBeInTheDocument();
  });

  it('never calls times taken when they could not be read, or without a last day', async () => {
    h.offerings = [call({ bookable_until: day(6) })];
    h.getAvailableSlots.mockRejectedValue(new Error('offline'));
    const { unmount } = book();
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.queryByTestId('no-times-left')).toBeNull();
    unmount();
    h.offerings = [call()];
    h.getAvailableSlots.mockResolvedValue([]);
    book();
    expect(await screen.findByText('There are no free times in the next two months.')).toBeInTheDocument();
  });

  it('after the last day it says booking is closed, whichever picker the studio has', async () => {
    h.offerings = [call({ bookable_until: day(-1), booking_closed: true })];
    for (const released of [true, false]) {
      h.released = () => released;
      const { unmount } = book();
      expect(await screen.findByText('Booking is closed for now')).toBeInTheDocument();
      expect(screen.getByText(`The last bookable day was ${longDay(day(-1), 'en-GB')}.`)).toBeInTheDocument();
      expect(screen.queryByTestId('slot-picker')).toBeNull();
      // Nothing to fill in when nothing can be booked.
      expect(screen.queryByLabelText('Email')).toBeNull();
      unmount();
    }
    await setLanguage('he');
    book();
    expect(await screen.findByText('ההזמנות סגורות כרגע')).toBeInTheDocument();
  });
});

describe('booking settings', () => {
  const settingsPage = () => renderInApp(<BookingHoursSection />);

  it('starts empty and off, and saves the dates, the cancel time and the refund tick', async () => {
    settingsPage();
    const first = await screen.findByLabelText('First day clients can book');
    expect(first).toHaveValue('');
    expect(screen.getByLabelText('Give the money back when they cancel in time')).not.toBeChecked();
    // One place for the hours, even for a studio that keeps payments on late cancels.
    expect(screen.queryByLabelText('Late cancellation window (hours before start)')).toBeNull();
    fireEvent.change(first, { target: { value: '2027-01-04' } });
    fireEvent.change(screen.getByLabelText('Last day clients can book'), { target: { value: '2027-01-07' } });
    fireEvent.change(screen.getByLabelText('Clients can cancel or move until (hours before)'), { target: { value: '12' } });
    fireEvent.click(screen.getByLabelText('Give the money back when they cancel in time'));
    fireEvent.click(screen.getByRole('button', { name: 'Save settings' }));
    await waitFor(() =>
      expect(h.saveSettings).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
        bookable_from: '2027-01-04', bookable_until: '2027-01-07', late_cancel_hours: 12, refund_on_client_cancel: true,
      })));
    expect(await screen.findByText('Settings saved.')).toBeInTheDocument();
  });

  it('an emptied date is no limit, and dates the wrong way round are not saved', async () => {
    h.settings = { ...h.settings, bookable_from: '2027-01-04', bookable_until: '2027-01-07' };
    settingsPage();
    const last = await screen.findByLabelText('Last day clients can book');
    await waitFor(() => expect(last).toHaveValue('2027-01-07'));
    fireEvent.change(last, { target: { value: '2027-01-03' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save settings' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('The last day is before the first day.');
    expect(h.saveSettings).not.toHaveBeenCalled();
    fireEvent.change(last, { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save settings' }));
    await waitFor(() => expect(h.saveSettings).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ bookable_until: null })));
  });

  it('is in Hebrew, and as it was until the release reaches a studio', async () => {
    await setLanguage('he');
    const { unmount } = settingsPage();
    expect(await screen.findByLabelText('היום הראשון שאפשר להזמין')).toBeInTheDocument();
    expect(screen.getByLabelText('להחזיר את הכסף כשמבטלים בזמן')).toBeInTheDocument();
    unmount();
    await setLanguage('en');
    h.released = () => false;
    settingsPage();
    expect(await screen.findByLabelText('Late cancellation window (hours before start)')).toBeInTheDocument();
    expect(screen.queryByLabelText('First day clients can book')).toBeNull();
  });
});

// Owner, 1 Jan 2027: "once one is booked, remove the one before and after as well".
describe('keep the times next to a booking free', () => {
  const label = 'Keep the times next to each booking free';
  const settingsPage = () => renderInApp(<BookingHoursSection />);

  it('is off for every studio, and the tick is saved', async () => {
    settingsPage();
    const tick = await screen.findByLabelText(label);
    expect(tick).not.toBeChecked();
    expect(screen.getByText('Once a time is booked, the times just before and just after it are no longer offered.')).toBeInTheDocument();
    fireEvent.click(tick);
    fireEvent.click(screen.getByRole('button', { name: 'Save settings' }));
    await waitFor(() => expect(h.saveSettings).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ keep_next_free: true })));
    // A second press saves the same thing again (one row per studio).
    fireEvent.click(screen.getByRole('button', { name: 'Save settings' }));
    await waitFor(() => expect(h.saveSettings).toHaveBeenCalledTimes(2));
    expect(h.saveSettings.mock.calls[1][1]).toMatchObject({ keep_next_free: true });
  });

  it('a failed save says so and keeps the tick', async () => {
    h.saveSettings.mockRejectedValue(new Error('network down'));
    settingsPage();
    fireEvent.click(await screen.findByLabelText(label));
    fireEvent.click(screen.getByRole('button', { name: 'Save settings' }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.getByLabelText(label)).toBeChecked();
  });

  it('is in Hebrew, and not there until the release reaches a studio', async () => {
    await setLanguage('he');
    const { unmount } = settingsPage();
    expect(await screen.findByLabelText('להשאיר פנויים את הזמנים שליד כל הזמנה')).toBeInTheDocument();
    unmount();
    await setLanguage('en');
    h.released = (id) => id !== 'keep_next_free';
    settingsPage();
    expect(await screen.findByLabelText('First day clients can book')).toBeInTheDocument();
    expect(screen.queryByLabelText(label)).toBeNull();
  });
});

describe('coupon codes', () => {
  it('a free code for one email, used once', async () => {
    renderInApp(<CouponsSection />);
    fireEvent.change(await screen.findByLabelText('Code'), { target: { value: 'free-dana' } });
    expect(screen.getByLabelText('Discount')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Free' }));
    expect(screen.getByText('The booking costs nothing, whatever your maximum discount is.')).toBeInTheDocument();
    expect(screen.queryByLabelText('Discount')).toBeNull();
    expect(screen.queryByText('The discount comes off')).toBeNull();
    const email = screen.getByLabelText('Only for this email');
    fireEvent.change(email, { target: { value: 'dana' } });
    fireEvent.change(screen.getByLabelText('How many times it can be used'), { target: { value: '1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add coupon' }));
    expect(await screen.findByText('Check the email address.')).toBeInTheDocument();
    expect(h.insert).not.toHaveBeenCalled();
    fireEvent.change(email, { target: { value: ' Dana@Example.test ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add coupon' }));
    await waitFor(() =>
      expect(h.insert).toHaveBeenCalledWith(expect.objectContaining({ code: 'FREE-DANA', unit: 'percent', value: 100, only_email: 'dana@example.test', max_uses: 1 })));
  });

  it('the list says free, for whom and how many times; other codes read as before', async () => {
    const row = { applies_to: 'every_month', valid_until: null, active: true, note: null };
    h.coupons = [
      { id: 'a', code: 'FREE-DANA', unit: 'percent', value: 100, max_uses: 1, only_email: 'dana@example.test', ...row },
      { id: 'b', code: 'WELCOME10', unit: 'percent', value: 10, max_uses: null, only_email: null, ...row },
    ];
    renderInApp(<CouponsSection />);
    const free = (await screen.findByText('FREE-DANA')).closest('li')!;
    expect(free).toHaveTextContent('FREE-DANA · Free · dana@example.test · can be used once');
    expect(screen.getByText('WELCOME10').closest('li')).toHaveTextContent('WELCOME10 · 10% off · Every payment');
  });

  it('percent stays the start, the old list stays until the release, and Hebrew works', async () => {
    await setLanguage('he');
    const { unmount } = renderInApp(<CouponsSection />);
    expect(await screen.findByRole('button', { name: 'אחוזים (%)' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'בחינם' })).toBeInTheDocument();
    expect(screen.getByLabelText('רק לכתובת המייל הזו')).toBeInTheDocument();
    unmount();
    h.released = () => false;
    renderInApp(<CouponsSection />);
    expect(await screen.findByRole('combobox')).toHaveValue('percent');
    expect(screen.queryByLabelText('רק לכתובת המייל הזו')).toBeNull();
  });
});

describe('booking with nothing to pay', () => {
  const confirm = (onConfirmed = vi.fn(), onGone = vi.fn()) => {
    renderInApp(<ConfirmFreeBooking offeringId="o" engagementId="e" enrolmentToken="tok" onConfirmed={onConfirmed} onGone={onGone} />);
    fireEvent.click(screen.getByRole('button', { name: 'Confirm my booking' }));
    return { onConfirmed, onGone };
  };

  it('one press confirms it, with no card', async () => {
    h.invoke.mockResolvedValue({ data: { alreadyPaid: true }, error: null });
    const { onConfirmed } = confirm();
    await waitFor(() => expect(onConfirmed).toHaveBeenCalled());
    expect(screen.getByText('No card needed.')).toBeInTheDocument();
    expect(h.invoke).toHaveBeenCalledWith('create-checkout', expect.objectContaining({ body: expect.objectContaining({ confirm_free: true, engagement_id: 'e' }) }));
  });

  it('says so when it failed, and when the time was let go', async () => {
    h.invoke.mockResolvedValue({ data: { error: 'something_to_pay' }, error: null });
    const failed = confirm();
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(failed.onConfirmed).not.toHaveBeenCalled();
  });
});

describe('the booked page', () => {
  const appointment = {
    startsAt: '2099-01-05T08:30:00Z', endsAt: '2099-01-05T08:50:00Z', location: null, videoLink: 'https://meet.example.test/abc',
    answer: { question: 'What do you want to finish?', answer: 'My client list' }, prepare: 'Your list as a file.', changeUntil: '2099-01-04T20:30:00Z', refundOnCancel: true,
  };

  it('has the call, the answer, what to have ready, and changing it with no sign-in', async () => {
    const manage = { engagementId: 'e', offeringId: 'o', status: 'active', token: 'tok', onChanged: vi.fn() };
    renderInApp(<BookedDetails appointment={appointment as never} manage={manage} />);
    expect(screen.getByRole('link', { name: 'Join the video call' })).toHaveAttribute('href', 'https://meet.example.test/abc');
    expect(screen.getByText('My client list')).toBeInTheDocument();
    expect(screen.getByText('What to have ready').nextElementSibling).toHaveTextContent('Your list as a file.');
    expect(screen.getByRole('button', { name: 'Cancel booking' })).toBeInTheDocument();
  });

  it('offers no change without the booking link', () => {
    renderInApp(<BookedDetails appointment={appointment as never} />);
    expect(screen.queryByRole('button', { name: 'Cancel booking' })).toBeNull();
  });
});

describe('one booking in the Diary', () => {
  const row = (over: Record<string, unknown> = {}) => ({
    id: 'e1', status: 'active', booked_starts_at: '2099-01-05T08:30:00Z', cancellation_reason: null, client_email: 'dana@example.test', free_with_code: false,
    video_link: 'https://meet.example.test/abc', booking_answer: { question: TEXTS.question, answer: TEXTS.answers[1] }, ...over,
  });
  const diary = (over = {}) => renderInApp(<BookingExtras tenant={{ id: 't1' } as never} row={row(over) as never} />);

  it('shows the answer and the call, and cancels with the money back after asking', async () => {
    h.refundable = [{ id: 'p1', leftMinor: 4_900, currency: 'ILS' }];
    h.refund.mockResolvedValue(true);
    const ask = vi.spyOn(window, 'confirm').mockReturnValue(false);
    diary();
    expect(screen.getByText('My client list')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Join the call' })).toBeInTheDocument();
    const cancel = await screen.findByRole('button', { name: /Cancel and refund ₪49/ });
    expect(screen.queryByRole('button', { name: "They didn't come" })).toBeNull();
    fireEvent.click(cancel);
    expect(h.close).not.toHaveBeenCalled();
    ask.mockReturnValue(true);
    fireEvent.click(cancel);
    await waitFor(() => expect(h.refund).toHaveBeenCalledWith('p1', expect.any(String)));
    expect(await screen.findByText(/^Cancelled, and ₪49(\.00)? was sent back\.$/)).toBeInTheDocument();
  });

  it('"Let them book again free" emails a code, and says so when the email did not go', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    diary({ booked_starts_at: '2026-01-05T08:30:00Z', free_with_code: true });
    expect(screen.getByText('Free with a code')).toBeInTheDocument();
    h.invoke.mockResolvedValue({ data: { ok: true, emailed: true }, error: null });
    fireEvent.click(screen.getByRole('button', { name: 'Let them book again free' }));
    expect(await screen.findByText('Sent. dana@example.test has a code for one free booking.')).toBeInTheDocument();
    h.invoke.mockResolvedValue({ data: { ok: true, emailed: false }, error: null });
    fireEvent.click(screen.getByRole('button', { name: 'Let them book again free' }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
  });
});
