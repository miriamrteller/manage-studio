// @vitest-environment jsdom
/**
 * Same kind as bug 29 Dec 2026 (record-payment-twice.test.tsx), found in refunds: a refund
 * pressed twice (a quick double click, or a retry after a lost reply) made a second refund row
 * and a second credit note, because refund-payment saved a new refund for every press.
 *
 * Now one press gives back once: the button is off with a loader from the first click, and the
 * same refund sends the same key, which the server turns into the refund already made. Two part
 * refunds started on purpose (two openings of the form) have their own keys.
 * Run: pnpm -C apps/web test refund-twice
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const h = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('@/lib/supabase', () => ({ supabase: { functions: { invoke: h.invoke } } }));
vi.mock('@/hooks/useTenant', () => ({ useTenant: () => ({ id: 't1', invoicing_provider: 'ypay' }) }));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'en' } }),
}));

import { RefundPaymentModal } from '@/features/finance/components/RefundPaymentModal';

afterEach(() => {
  cleanup();
  h.invoke.mockReset();
});

const open = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { mutations: { retry: false } } })}>
      <RefundPaymentModal
        paymentId="pay-1"
        totalMinor={35000}
        alreadyRefundedMinor={0}
        currency="ILS"
        provider="manual"
        onRefunded={() => {}}
        onCancel={() => {}}
      />
    </QueryClientProvider>,
  );
const keyOf = (call: number) => (h.invoke.mock.calls[call][1] as { body: { request_key: string } }).body.request_key;

describe('refunds: one press gives back once', () => {
  it('a quick second click gives nothing back again', async () => {
    let reply: (v: unknown) => void = () => {};
    h.invoke.mockReturnValue(new Promise((resolve) => (reply = resolve)));
    open();
    const button = screen.getByRole('button', { name: 'finance.refund_payment.submit' });
    fireEvent.click(button);
    fireEvent.click(button);
    await waitFor(() => expect(button).toBeDisabled());
    expect(h.invoke).toHaveBeenCalledTimes(1);
    reply({ data: { ok: true, refundPaymentId: 'r1' }, error: null });
    await waitFor(() => expect(screen.getByRole('status')).toBeInTheDocument());
    expect(button).toBeDisabled();
    expect(h.invoke).toHaveBeenCalledTimes(1);
  });

  it('a retry after a failed reply is the same refund; a new opening is a new one', async () => {
    h.invoke.mockResolvedValueOnce({ data: null, error: new Error('timeout') });
    h.invoke.mockResolvedValue({ data: { ok: true, refundPaymentId: 'r1' }, error: null });
    open();
    fireEvent.click(screen.getByRole('button', { name: 'finance.refund_payment.submit' }));
    await waitFor(() => expect(h.invoke).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getByRole('button', { name: 'finance.refund_payment.submit' })).not.toBeDisabled());
    fireEvent.click(screen.getByRole('button', { name: 'finance.refund_payment.submit' }));
    await waitFor(() => expect(h.invoke).toHaveBeenCalledTimes(2));
    expect(keyOf(1)).toBe(keyOf(0));
    cleanup();
    open();
    fireEvent.click(screen.getByRole('button', { name: 'finance.refund_payment.submit' }));
    await waitFor(() => expect(h.invoke).toHaveBeenCalledTimes(3));
    expect(keyOf(2)).not.toBe(keyOf(0));
  });
});
