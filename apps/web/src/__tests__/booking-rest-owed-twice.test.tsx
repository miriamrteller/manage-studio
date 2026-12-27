/**
 * Bug (24 Dec 2026, "booking rest owed twice"): recording part of a booking's price by hand (or
 * confirming a deposit from a payment screenshot) turned the booking "Confirmed" and left what
 * was still to pay in two places on a package with a deposit: a month part (record-payment set
 * period_due_minor) and the booking balance (finalise-payment). Owed to you and the client's
 * Owes then showed the rest twice. The Diary's Record payment also had no "All of it / Part of
 * it" choice, so a typing slip read as paid in full.
 *
 * Root cause: two rules for what is left of a booking, and a part-payment choice each form had to
 * opt into. Now a booking's rest is only ever its balance (packages/shared bookingRestMinor), and
 * the choice is on by default. This test keeps both in place.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ReactNode } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { bookingRestMinor } from '@shared/packageBooking';

const invoke = vi.fn();
vi.mock('@/lib/supabase', () => ({ supabase: { functions: { invoke: (...a: unknown[]) => invoke(...a) } } }));
vi.mock('@/features/whats-new/useEarlyFeatures', () => ({ useIsReleased: () => () => true }));
vi.mock('@/features/finance/hooks/useManualPaymentMethods', () => ({ useManualPaymentMethods: () => ['cash', 'bank'] }));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, vars?: Record<string, unknown>) => (vars?.amount ? `${key}:${String(vars.amount)}` : key),
    i18n: { language: 'en' },
  }),
}));

import { RecordPaymentModal, partLeftText } from '../features/finance/components/RecordPaymentModal';

const ROOT = join(__dirname, '../../../..');
const wrap = (ui: ReactNode) => render(<QueryClientProvider client={new QueryClient()}>{ui}</QueryClientProvider>);
const t = ((key: string, vars?: Record<string, unknown>) => (vars?.amount ? `${key}:${String(vars.amount)}` : key)) as never;

afterEach(() => {
  cleanup();
  invoke.mockReset();
});

describe('bug: booking rest owed twice', () => {
  it('a booking part-paid by hand leaves its rest once, deposit at booking or not', () => {
    expect(bookingRestMinor({ priceMinor: 50000, discountRow: null, hasBookedTime: true, paidMinor: 100 }).restMinor).toBe(49900);
  });

  it('record-payment leaves a booking out of the month parts (the booking balance holds its rest)', () => {
    const src = readFileSync(join(ROOT, 'supabase/functions/record-payment/index.ts'), 'utf8');
    expect(src).toMatch(/period_due_minor: isBooking \? null : pricing\.totalMinor/);
    expect(src).toMatch(/const period = isBooking \? null :/);
  });

  it('every Record payment form asks All of it / Part of it unless a caller turns it off', () => {
    wrap(<RecordPaymentModal engagementId="eng-1" onRecorded={vi.fn()} defaultAmountMinor={50000} currency="ILS" />);
    expect(screen.getByRole('radio', { name: /finance.record_payment.choice.all/ })).toBeChecked();
  });

  it('after a part payment on a booking, the form says what is still to pay for this booking', async () => {
    invoke.mockResolvedValue({ data: { ok: true, leftMinor: 49900, booking: true }, error: null });
    const onRecorded = vi.fn();
    wrap(<RecordPaymentModal engagementId="eng-1" onRecorded={onRecorded} defaultAmountMinor={50000} currency="ILS" />);
    fireEvent.click(screen.getByRole('radio', { name: 'finance.record_payment.choice.part' }));
    fireEvent.change(screen.getByLabelText(/finance.record_payment.choice.amount/), { target: { value: '1' } });
    fireEvent.click(screen.getByRole('button', { name: 'finance.record_payment.submit' }));
    await waitFor(() => expect(onRecorded).toHaveBeenCalled());
    expect(String(onRecorded.mock.calls[0][0])).toContain('finance.record_payment.booking_left');
    expect(partLeftText(t, { leftMinor: 0, booking: true }, String, 'en')).toBe('');
  });
});
