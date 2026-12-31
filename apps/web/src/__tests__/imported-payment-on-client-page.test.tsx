/**
 * Bug (29 Dec 2026): a client whose payments came from the studio's own sheet had no Make receipt or
 * Send receipt on their page; only payments recorded in OpalSwift did. For every kind of business.
 * Run: pnpm -C apps/web test imported-payment-on-client-page.test.tsx
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { renderInApp, setLanguage, setTenant } from './helpers/verticalHarness';
import type { FakeTenantKind } from './helpers/fakeTenantState';

vi.mock('@/hooks/useTenant', async () => (await import('./helpers/fakeTenantState')).tenantHookMock());
vi.mock('@/hooks/useLanguage', async () => (await import('./helpers/fakeTenantState')).languageHookMock());
vi.mock('@/features/whats-new/useEarlyFeatures', () => ({ useIsReleased: () => () => true }));
vi.mock('@/features/receipts/PaymentReceiptBox', () => ({
  PaymentReceiptBox: ({ paymentId }: { paymentId: string }) => <div>receipt-box:{paymentId}</div>,
}));

const h = vi.hoisted(() => ({
  calls: [] as Array<[string, Record<string, unknown>]>,
  result: { ok: true, payment_id: 'p1' } as Record<string, unknown>,
  email: { ok: true } as Record<string, unknown>,
}));
vi.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: async (name: string, args: Record<string, unknown>) => {
      // Reading what goes on the receipt: receipt-client-details-box.test.tsx.
      if (name === 'get_client_receipt_details') return { data: { person_id: 'c1', name: 'Dana Marlow', address: null, phone: null, tax_number: null }, error: null };
      h.calls.push([name, args]);
      return { data: name === 'save_imported_income_email' ? h.email : null, error: null };
    },
    functions: {
      invoke: async (name: string, { body }: { body: Record<string, unknown> }) => {
        h.calls.push([name, body]);
        return { data: { results: [{ income_id: 'i1', ...h.result }] }, error: null };
      },
    },
  },
}));

import { PersonPayments } from '@/features/people/components/PersonPayments';
import type { StudentImportedIncome, StudentPayment } from '@/features/students/hooks/useStudentDetail';
import { planImportedReceipt } from '../../../../supabase/functions/_shared/payments/imported-receipt.ts';

const imported = (over: Partial<StudentImportedIncome> = {}): StudentImportedIncome => ({
  id: 'i1', income_date: '2026-11-15', amount_minor: 45000, job_name: 'Marlow F', description: null, payment_method: 'Bit', studio_method: null,
  payer_email: null, receipt_book: null, receipt_number: null, payment_id: null, extra: [{ label: 'Type of Job', value: 'Family' }], ...over,
});
const recorded = (over: Partial<StudentPayment> = {}): StudentPayment => ({
  id: 'p1', engagement_id: null, charge_type: 'initial', status: 'succeeded', total_amount_minor: 45000, refund_amount_minor: 0,
  currency: 'ILS', provider: 'manual', payment_method: 'bit', paid_at: '2026-11-15T12:00:00Z', description: 'Marlow F', ...over,
});
const changed = vi.fn();
const show = (rows: StudentImportedIncome[], { email = 'dana@example.com' as string | null, payments = [] as StudentPayment[], kind = 'photographer' as FakeTenantKind, provider = 'ypay' } = {}) => {
  setTenant(kind, { invoicing_provider: provider, language_default: 'en' });
  return renderInApp(
    <PersonPayments client={{ id: 'c1', email }} noReceipts={{ personId: 'c1', on: false }} payments={payments} importedIncome={rows} loading={false} failed={false} onRefunded={changed} />,
  );
};
const made = () => h.calls.filter(([name]) => name === 'send-imported-receipts');
const makeButton = () => screen.getByRole('button', { name: 'Make receipt' });

beforeEach(async () => {
  h.calls = [];
  h.result = { ok: true, payment_id: 'p1' };
  h.email = { ok: true };
  changed.mockClear();
  window.localStorage.clear();
  await setLanguage('en');
});

describe('an imported payment on the client’s page', () => {
  it.each(['photographer', 'generic', 'beautician', 'dance'] as FakeTenantKind[])('%s: one press on Make receipt makes it, once, and sends the client nothing', async (kind) => {
    show([imported()], { kind });
    // The comment is there to check before the press; left as it is, the server writes the same one.
    expect(screen.getByRole('textbox', { name: 'Comment on the receipt' })).toHaveValue('Family');
    const make = makeButton();
    fireEvent.click(make);
    fireEvent.click(make);
    await waitFor(() => expect(made()).toHaveLength(1));
    expect(made()[0][1]).toEqual({ rows: [{ income_id: 'i1' }], create_only: true });
    await waitFor(() => expect(changed).toHaveBeenCalled());
    expect(h.calls.map(([name]) => name)).toEqual(['send-imported-receipts']);
  });

  it('every imported payment has its own, the older ones too', () => {
    show([imported(), imported({ id: 'i2', income_date: '2026-10-01' })]);
    fireEvent.click(screen.getByRole('button', { name: /all 2 payments/i }));
    expect(screen.getAllByRole('button', { name: 'Make receipt' })).toHaveLength(2);
  });

  it('once made it is one payment, with Open and Send, never listed twice', () => {
    show([imported({ payment_id: 'p1' })], { payments: [recorded()] });
    expect(screen.getAllByTestId(/^(client-payment|imported-income)$/)).toHaveLength(1);
    expect(screen.getByText('receipt-box:p1')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Make receipt' })).toBeNull();
    // Still says where it came from.
    expect(screen.getByText(/spreadsheet/i)).toBeInTheDocument();
  });

  it('asks only for what is missing: the email YPay needs, saved before the receipt is made', async () => {
    show([imported()], { email: null });
    expect(makeButton()).toBeDisabled();
    fireEvent.change(screen.getByRole('textbox', { name: "Client's email" }), { target: { value: 'dana@example.com' } });
    fireEvent.click(makeButton());
    await waitFor(() => expect(made()).toHaveLength(1));
    expect(h.calls[0]).toEqual(['save_imported_income_email', { p_income_id: 'i1', p_email: 'dana@example.com' }]);
  });

  it('an email another client has makes no receipt and says whose it is', async () => {
    h.email = { ok: false, reason: 'in_use', name: 'Noa Marlow' };
    show([imported()], { email: null });
    const make = makeButton();
    fireEvent.change(screen.getByRole('textbox', { name: "Client's email" }), { target: { value: 'noa@example.com' } });
    fireEvent.click(make);
    expect(await screen.findByText(/Noa Marlow already has this email/)).toBeInTheDocument();
    expect(made()).toHaveLength(0);
  });

  it('a service that needs no email doesn’t ask for one', () => {
    show([imported()], { email: null, provider: 'takbull' });
    expect(screen.queryByRole('textbox', { name: "Client's email" })).toBeNull();
    expect(makeButton()).toBeEnabled();
  });

  it('how it was paid is asked when the sheet’s words don’t say, and saves by itself', async () => {
    show([imported({ payment_method: 'visa' })]);
    expect(makeButton()).toBeDisabled();
    fireEvent.change(screen.getByRole('combobox', { name: /Paid by/ }), { target: { value: 'cash' } });
    await waitFor(() => expect(h.calls[0]).toEqual(['save_imported_income_method', { p_income_id: 'i1', p_method: 'cash' }]));
  });

  it('says why when it can’t be made', async () => {
    h.result = { ok: false, reason: 'already_sent' };
    show([imported()]);
    fireEvent.click(makeButton());
    expect(await screen.findByText('This payment already has its receipt.')).toBeInTheDocument();
  });

  it('a payment with a receipt from the old system shows its number, never a second receipt', () => {
    show([imported({ receipt_book: '3', receipt_number: '118' })]);
    expect(screen.getByText('Receipt 3/118, from your old system')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Make receipt' })).toBeNull();
  });

  it.each(['none', 'grow'])('no button where %s can’t make one', (provider) => {
    show([imported()], { provider });
    expect(screen.queryByRole('button', { name: 'Make receipt' })).toBeNull();
  });

  it('Hebrew', async () => {
    await setLanguage('he');
    show([imported()]);
    expect(screen.getByRole('button', { name: 'הפקת קבלה' })).toBeEnabled();
  });
});

describe('a row with no payer’s name', () => {
  const row = {
    id: 'i1', tenant_id: 't1', income_date: '2026-11-15', amount_minor: 100, payer_name: null, payer_email: null, payment_method: 'cash', job_name: null,
    receipt_book: null, receipt_number: null, payment_id: null,
  };
  it('takes the name of the client it is joined to; with neither, it says so', () => {
    expect(planImportedReceipt({ ...row, person_id: 'c1', person: { email: 'a@example.com', name: 'Dana Marlow' } }, 't1', {}, true)).toMatchObject({ ok: true, name: 'Dana Marlow' });
    expect(planImportedReceipt(row, 't1', {}, false)).toEqual({ ok: false, reason: 'no_name' });
  });
});
