// @vitest-environment jsdom
/**
 * Bug 30 Dec 2026 (daily app tester, dev): from Owed to you, "Record payment" pressed within about
 * two seconds recorded the money as a standalone "Other" payment, because what the client owes had
 * not loaded yet. The booking stayed "Awaiting payment" and still showed as owed, so the client
 * could be asked to pay again. Save now waits, with its loader, until their open items are in.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';

const h = vi.hoisted(() => ({
  invoke: vi.fn(),
  release: null as null | (() => void),
}));

const ENGAGEMENTS = [
  { id: 'e1', status: 'pending_payment', offering: { id: 'o1', name: 'Session', price_minor: 20000, billing_mode: 'one_time' } },
];

function chain(table: string) {
  const q: Record<string, unknown> = {};
  for (const m of ['select', 'eq', 'neq', 'in', 'gt', 'order', 'limit']) q[m] = () => q;
  q.then = (resolve: (v: unknown) => void) => {
    if (table !== 'engagements') return resolve({ data: [], error: null });
    // What the client owes arrives only when the test lets it (a slow phone or network).
    h.release = () => resolve({ data: ENGAGEMENTS, error: null });
  };
  return q;
}
vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: (table: string) => chain(table),
    rpc: async () => ({ data: null, error: null }),
    functions: { invoke: h.invoke },
  },
}));
vi.mock('@/hooks/useTenant', () => ({
  useTenant: () => ({ id: 'tenant-1', currency: 'ILS', invoicing_provider: 'none' }),
}));
vi.mock('@/features/finance/hooks/useManualPaymentMethods', () => ({
  useManualPaymentMethods: () => ['cash', 'bank_transfer'],
}));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (k: string, o?: Record<string, unknown>) => (o?.name ? `${k}:${o.name}` : k),
    i18n: { language: 'en' },
  }),
}));

import { RecordAnyPaymentForm } from '@/features/finance/components/RecordAnyPaymentForm';

afterEach(() => {
  cleanup();
  h.invoke.mockReset();
  h.release = null;
});

describe('Record payment pressed before what they owe has loaded (bug 30 Dec 2026)', () => {
  it('waits, then records it against the booking it was opened for, never as "Other"', async () => {
    h.invoke.mockResolvedValue({ data: { ok: true, paymentId: 'pay-1' }, error: null });
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter>
          <RecordAnyPaymentForm
            onRecorded={() => {}}
            prefill={{ person: { id: 'p1', name: 'Test Cohen' }, itemKey: 'first:e1', amountMinor: 20000 }}
          />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    const save = screen.getByRole('button', { name: 'finance.record_payment.submit' });
    // Still loading: pressing does nothing.
    expect(save).toBeDisabled();
    fireEvent.click(save);
    expect(h.invoke).not.toHaveBeenCalled();

    await waitFor(() => expect(h.release).not.toBeNull());
    h.release!();
    await waitFor(() => expect(screen.getByLabelText('finance.record_payment.any.for')).toHaveValue('first:e1'));
    await waitFor(() => expect(save).not.toBeDisabled());
    fireEvent.click(save);
    await waitFor(() => expect(h.invoke).toHaveBeenCalledTimes(1));
    const [fn, { body }] = h.invoke.mock.calls[0];
    expect(fn).toBe('record-payment');
    expect(body).toMatchObject({ engagement_id: 'e1', amount_minor: 20000 });
    expect(body).not.toHaveProperty('person_id');
  });
});
