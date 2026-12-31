// @vitest-environment jsdom
/**
 * Bug 29 Dec 2026 ("it made 2 receipts on record payment"): the same cash payment was recorded
 * twice, 28 seconds apart, and each got its own receipt. After a payment was recorded the form
 * stayed filled with Save still there, and the server made a new payment for every press.
 *
 * Now one press of Save records one payment:
 * - the form sends a key that stays the same while the form says the same thing, and once
 *   recorded shows "Record another payment" in place of Save (a new key for a new payment);
 * - the server returns the payment already recorded with that key, never a second one.
 * Run: pnpm -C apps/web test record-payment-twice
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { makeFakeSupabase } from '../test/fakeSupabase';
import {
  alreadyRecorded,
  isRequestKeyClash,
  requestKeyColumn,
} from '../../../../supabase/functions/_shared/payments/record-request-key';
import {
  StandalonePaymentSchema,
  standalonePaymentRow,
} from '../../../../supabase/functions/_shared/payments/record-standalone-payment';
import { newRequestKey } from '@/features/finance/hooks/useRecordRequestKey';

const h = vi.hoisted(() => ({ invoke: vi.fn(), chosen: null as null | { id: string; name: string } }));

function chain(rows: unknown[]) {
  const q: Record<string, unknown> = {};
  for (const m of ['select', 'eq', 'neq', 'in', 'gt', 'order', 'limit']) q[m] = () => q;
  q.then = (resolve: (v: unknown) => void) => resolve({ data: rows, error: null });
  return q;
}
vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: () => chain([]),
    rpc: async () => ({ data: null, error: null }),
    functions: { invoke: h.invoke },
  },
}));
vi.mock('@/hooks/useTenant', () => ({
  useTenant: () => ({ id: 'tenant-1', currency: 'ILS', invoicing_provider: 'ypay' }),
}));
vi.mock('@/features/finance/hooks/useManualPaymentMethods', () => ({
  useManualPaymentMethods: () => ['cash', 'bank_transfer'],
}));
vi.mock('@/components/shared/PersonSearchCombobox', () => ({
  PersonSearchCombobox: ({ onSelect, label }: { onSelect: (p: unknown) => void; label: string }) => (
    <button type="button" onClick={() => h.chosen && onSelect(h.chosen)}>
      {`pick:${label}`}
    </button>
  ),
}));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'en' } }),
}));

import { RecordAnyPaymentForm } from '@/features/finance/components/RecordAnyPaymentForm';

afterEach(() => {
  cleanup();
  h.invoke.mockReset();
  h.chosen = null;
});

const keyOf = (call: number) => (h.invoke.mock.calls[call][1] as { body: { request_key: string } }).body.request_key;

describe('bug 29 Dec 2026: one Save, one payment, one receipt', () => {
  it('once recorded, Save gives way to "Record another payment"; the same form sends the same key', async () => {
    h.chosen = { id: 'p1', name: 'Dana' };
    h.invoke.mockResolvedValue({ data: { ok: true, paymentId: 'pay-1' }, error: null });
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter>
          <RecordAnyPaymentForm onRecorded={() => {}} />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'pick:finance.record_payment.any.client' }));
    fireEvent.change(screen.getByLabelText(/finance.record_payment.amount/), { target: { value: '1535' } });
    // Recording and making the receipt are separate (owner, 29 Dec 2026): the comment is under "Make it now".
    fireEvent.click(screen.getByRole('radio', { name: 'finance.receipt_later.now' }));
    fireEvent.change(screen.getByLabelText(/receipt_comment|comment\.label/), { target: { value: 'Deposit for the album' } });
    // What they owe loads first (bug 30 Dec 2026: Save waits for it, never records it as "Other").
    await waitFor(() => expect(screen.getByRole('button', { name: 'finance.record_payment.submit' })).not.toBeDisabled());
    fireEvent.click(screen.getByRole('button', { name: 'finance.record_payment.submit' }));
    await waitFor(() => expect(h.invoke).toHaveBeenCalledTimes(1));
    const first = keyOf(0);
    expect(JSON.stringify(h.invoke.mock.calls[0][1])).toContain('Deposit for the album');
    expect(first).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);

    // Recorded: the filled form no longer offers Save, so it can't be recorded again by mistake.
    await waitFor(() => expect(screen.queryByRole('button', { name: 'finance.record_payment.submit' })).toBeNull());
    expect(screen.getByRole('status')).toHaveTextContent('finance.record_payment.success');

    // A genuinely new payment is one tap away, and gets a new key.
    fireEvent.click(screen.getByRole('button', { name: 'finance.record_payment.record_another' }));
    fireEvent.click(screen.getByRole('button', { name: 'finance.record_payment.submit' }));
    await waitFor(() => expect(h.invoke).toHaveBeenCalledTimes(2));
    expect(keyOf(1)).not.toBe(first);
    // …and its own comment: what was typed for the last receipt never lands on this one.
    expect(JSON.stringify(h.invoke.mock.calls[1][1])).not.toContain('Deposit for the album');
  });

  it('Save is off with a loader from the very first click: a quick second click records nothing', async () => {
    h.chosen = { id: 'p1', name: 'Dana' };
    let reply: (v: unknown) => void = () => {};
    h.invoke.mockReturnValue(new Promise((resolve) => (reply = resolve)));
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter>
          <RecordAnyPaymentForm onRecorded={() => {}} />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'pick:finance.record_payment.any.client' }));
    fireEvent.change(screen.getByLabelText(/finance.record_payment.amount/), { target: { value: '1535' } });
    // What they owe loads first (bug 30 Dec 2026: Save waits for it, never records it as "Other").
    await waitFor(() => expect(screen.getByRole('button', { name: 'finance.record_payment.submit' })).not.toBeDisabled());
    const save = screen.getByRole('button', { name: 'finance.record_payment.submit' });
    fireEvent.click(save);
    fireEvent.click(save);
    fireEvent.click(save);
    await waitFor(() => expect(save).toBeDisabled());
    expect(h.invoke).toHaveBeenCalledTimes(1);
    reply({ data: { ok: true, paymentId: 'pay-1' }, error: null });
    await waitFor(() => expect(screen.getByRole('button', { name: 'finance.record_payment.record_another' })).toBeInTheDocument());
    expect(h.invoke).toHaveBeenCalledTimes(1);
  });

  it('a press that failed (lost reply) is tried again with the same key', async () => {
    h.chosen = { id: 'p1', name: 'Dana' };
    h.invoke.mockResolvedValueOnce({ data: null, error: new Error('timeout') });
    h.invoke.mockResolvedValueOnce({ data: { ok: true, paymentId: 'pay-1', alreadyRecorded: true }, error: null });
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter>
          <RecordAnyPaymentForm onRecorded={() => {}} />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'pick:finance.record_payment.any.client' }));
    fireEvent.change(screen.getByLabelText(/finance.record_payment.amount/), { target: { value: '1535' } });
    // What they owe loads first (bug 30 Dec 2026: Save waits for it, never records it as "Other").
    await waitFor(() => expect(screen.getByRole('button', { name: 'finance.record_payment.submit' })).not.toBeDisabled());
    fireEvent.click(screen.getByRole('button', { name: 'finance.record_payment.submit' }));
    await waitFor(() => expect(screen.getByRole('alert')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'finance.record_payment.submit' }));
    await waitFor(() => expect(h.invoke).toHaveBeenCalledTimes(2));
    expect(keyOf(1)).toBe(keyOf(0));
  });

  it('the server finds the payment already recorded with the key, in this studio only', async () => {
    const key = newRequestKey();
    const fake = makeFakeSupabase({
      payments: [
        { id: 'pay-1', tenant_id: 'studio-a', record_request_key: key },
        { id: 'pay-2', tenant_id: 'studio-a', record_request_key: null },
      ],
    });
    expect(await alreadyRecorded(fake.client as never, 'studio-a', key)).toBe('pay-1');
    expect(await alreadyRecorded(fake.client as never, 'studio-b', key)).toBeNull();
    expect(await alreadyRecorded(fake.client as never, 'studio-a', undefined)).toBeNull();
    expect(await alreadyRecorded(fake.client as never, 'studio-a', newRequestKey())).toBeNull();
  });

  it('a standalone payment carries the key, so the database keeps it to one payment', () => {
    const key = newRequestKey();
    const body = StandalonePaymentSchema.parse({ person_id: '00000000-0000-4000-8000-000000000001', amount_minor: 153500, method: 'cash', request_key: key });
    const row = standalonePaymentRow({
      tenantId: 't', personId: 'p', accountId: null, offering: null, amountMinor: body.amount_minor, currency: 'ILS',
      method: body.method, paidAt: '2026-12-29T12:51:05Z', actorUserId: 'u', ref: 'r', requestKey: body.request_key,
    });
    expect(row.record_request_key).toBe(key);
    expect(requestKeyColumn(undefined)).toEqual({});
    expect(isRequestKeyClash({ code: '23505', message: 'duplicate key value violates unique constraint "payments_record_request_key_uniq" (record_request_key)' })).toBe(true);
    expect(isRequestKeyClash({ code: '23505', message: 'duplicate key value violates unique constraint "payments_provider_payment_ref_key"' })).toBe(false);
  });
});
