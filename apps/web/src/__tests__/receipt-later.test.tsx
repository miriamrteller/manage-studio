// @vitest-environment jsdom
/**
 * Recording a payment and making its receipt are separate (owner, 29 Dec 2026). The form starts on
 * "Make it later" (her choice), then as the studio left it. After saving, the payment's receipt box
 * shows straight away so Make receipt is one press.
 * Run: pnpm -C apps/web test receipt-later.test.tsx
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { renderInApp, setLanguage, setTenant } from './helpers/verticalHarness';

vi.mock('@/hooks/useTenant', async () => (await import('./helpers/fakeTenantState')).tenantHookMock());
vi.mock('@/hooks/useLanguage', async () => (await import('./helpers/fakeTenantState')).languageHookMock());
vi.mock('@/features/whats-new/useEarlyFeatures', () => ({ useIsReleased: () => () => true }));

const db = vi.hoisted(() => ({
  calls: [] as Array<{ fn: string; body: Record<string, unknown> }>,
  last: {} as Record<string, boolean>,
}));
vi.mock('@/lib/supabase', () => {
  const from = (table: string) => {
    const rows: Record<string, unknown> = {
      tenants: db.last,
      people: { email: 'dana@example.com', no_receipts_or_sign_in: false },
      engagements: { person_id: 'c1' },
      user_profiles: [{ email: 'owner@example.com' }],
    };
    const answer = { data: rows[table] ?? [], error: null };
    const chain: Record<string, unknown> = {};
    for (const m of ['select', 'eq', 'contains', 'order', 'limit', 'in', 'is', 'not', 'neq', 'gte', 'lte']) chain[m] = () => chain;
    chain.maybeSingle = async () => answer;
    chain.then = (done: (v: unknown) => unknown) => Promise.resolve(answer).then(done);
    return chain;
  };
  return {
    supabase: {
      from,
      rpc: async () => ({ data: [], error: null }),
      functions: {
        invoke: async (fn: string, { body }: { body: Record<string, unknown> }) => {
          db.calls.push({ fn, body });
          return { data: { ok: true, paymentId: 'p1' }, error: null };
        },
      },
    },
  };
});
vi.mock('@/features/receipts/PaymentReceiptBox', () => ({
  PaymentReceiptBox: ({ paymentId }: { paymentId: string }) => <button type="button">Make receipt {paymentId}</button>,
}));

import { RecordPaymentModal } from '@/features/finance/components/RecordPaymentModal';
import { JustRecordedReceipt } from '@/features/receipts/JustRecordedReceipt';
import { dismissReceiptLater } from '@/features/receipts/justRecorded';

const record = () =>
  renderInApp(
    <>
      <JustRecordedReceipt />
      <RecordPaymentModal engagementId="e1" onRecorded={() => {}} defaultAmountMinor={45000} currency="ILS" />
    </>,
  );
const save = () => fireEvent.click(screen.getByRole('button', { name: 'Record payment' }));

beforeEach(async () => {
  db.calls = [];
  db.last = { receipt_email_client: true };
  act(() => dismissReceiptLater());
  setTenant('generic', { invoicing_provider: 'takbull' });
  await setLanguage('en');
});

describe('Make it later', () => {
  it('is the first choice: nothing about emailing, the payment goes without a receipt, and its box shows after saving', async () => {
    record();
    const group = within(await screen.findByTestId('record-payment-emails'));
    expect(group.getByRole('radio', { name: 'Make it later' })).toBeChecked();
    expect(group.queryByRole('checkbox')).toBeNull();
    expect(group.getByText('It waits for you in Finance › Payments received › Receipts.')).toBeInTheDocument();
    save();
    await waitFor(() => expect(db.calls).toHaveLength(1));
    expect(db.calls[0].body).toMatchObject({ engagement_id: 'e1', make_receipt: false });
    const box = await screen.findByTestId('just-recorded-receipt');
    expect(within(box).getByText('Payment recorded. No receipt yet.')).toBeInTheDocument();
    expect(within(box).getByRole('button', { name: 'Make receipt p1' })).toBeInTheDocument();
    fireEvent.click(within(box).getByRole('button', { name: 'Close' }));
    expect(screen.queryByTestId('just-recorded-receipt')).toBeNull();
  });

  it('Make it now: the email tick shows, the receipt is made with the payment, and no box after', async () => {
    record();
    fireEvent.click(await screen.findByRole('radio', { name: 'Make it now' }));
    expect(screen.getByRole('checkbox', { name: /Email to client/ })).toBeChecked();
    save();
    await waitFor(() => expect(db.calls).toHaveLength(1));
    expect(db.calls[0].body).toMatchObject({ make_receipt: true, email_client: true });
    expect(screen.queryByTestId('just-recorded-receipt')).toBeNull();
  });

  it('starts as the studio left it', async () => {
    db.last = { receipt_email_client: true, receipt_make_now: true };
    record();
    await waitFor(() => expect(screen.getByRole('radio', { name: 'Make it now' })).toBeChecked());
  });

  it('Hebrew', async () => {
    await setLanguage('he');
    record();
    expect(await screen.findByRole('radio', { name: 'להפיק אחר כך' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'להפיק עכשיו' })).not.toBeChecked();
    expect(screen.getByText('היא מחכה לכם בכספים › תשלומים שהתקבלו › קבלות.')).toBeInTheDocument();
  });
});
